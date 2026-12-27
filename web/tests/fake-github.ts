import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

const id = (text: string) => createHash('sha1').update(text).digest('hex')
async function json(request: IncomingMessage): Promise<unknown> {
  let body = ''
  for await (const chunk of request.setEncoding('utf8')) body += chunk
  return JSON.parse(body)
}

/** Answers like api.github.com for one repository whose files are tests/golden/library. Takes commits as well. */
export class FakeGitHub {
  commit = 'a'.repeat(40)
  isPrivate = true
  token = 'golden-token-not-real'
  /** Android devices that have published a full sync. */
  devices: string[] = []
  readonly requests: string[] = []
  /** Files that differ from the golden library; null means the file is gone. */
  readonly files = new Map<string, Buffer | null>()
  /** False for a token with which nothing can be written. */
  canWrite = true
  /** What was sent, newest last. */
  readonly pushed: { message: string; files: Map<string, string> }[] = []
  /** The files of commits that are no longer the newest. */
  private readonly history = new Map<string, Map<string, Buffer | null>>()
  private readonly trees = new Map<string, Map<string, string>>()
  /** Uploaded files, and those that a tree has put at a path. */
  readonly blobs = new Map<string, Buffer>()
  private readonly placed = new Map<string, Map<string, Buffer>>()
  private readonly commits = new Map<string, { parent: string; message: string; tree: string }>()
  /** Answers a request instead of the normal code when it returns true. */
  intercept: (request: IncomingMessage, response: ServerResponse) => boolean = () => false
  private readonly server = createServer((request, response) => void this.answer(request, response))

  async start(): Promise<string> {
    await new Promise<void>(resolve => this.server.listen(0, '127.0.0.1', resolve))
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`
  }

  stop(): void {
    this.server.closeAllConnections()
    this.server.close()
  }

  private async answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url!, 'http://fake')
    this.requests.push(`${request.method} ${url.pathname}`)
    if (this.intercept(request, response)) return
    const send = (status: number, body: string | Buffer, headers = {}) => response.writeHead(status, headers).end(body)
    if (request.headers.authorization !== `Bearer ${this.token}`) return void send(401, '{}')
    const path = decodeURIComponent(url.pathname)
    if (path === '/repos/reader/library') {
      return void send(200, JSON.stringify({ private: this.isPrivate, permissions: { push: this.canWrite } }))
    }
    if (path === '/repos/reader/library/git/ref/heads/main') {
      const etag = `"${this.commit}"`
      if (request.headers['if-none-match'] === etag) return void send(304, '')
      return void send(200, JSON.stringify({ object: { sha: this.commit } }), { etag })
    }
    if (request.method !== 'GET') return this.take(path, await json(request), (status, body) => send(status, JSON.stringify(body)))
    const parent = path.match(/^\/repos\/reader\/library\/git\/commits\/(\w+)$/)?.[1]
    if (parent) return void send(200, JSON.stringify({ tree: { sha: id(`tree of ${parent}`) } }))
    const file = path.match(/^\/repos\/reader\/library\/contents\/(.+)$/)?.[1]
    const ref = url.searchParams.get('ref')!
    const files = ref === this.commit ? this.files : this.history.get(ref)
    if (!file || !files) return void send(404, '{}')
    if (file === 'vayana/snapshots' && this.devices.length) {
      return void send(200, JSON.stringify(this.devices.map(name => ({ type: 'file', name }))))
    }
    const changed = files.get(file)
    const body = changed !== undefined ? changed
      : await readFile(new URL(`golden/library/${file}`, import.meta.url)).catch(() => null)
    send(body ? 200 : 404, body ?? '{}')
  }

  private take(path: string, body: any, send: (status: number, body: object) => void): void {
    if (!this.canWrite) return send(403, { message: 'Resource not accessible by personal access token' })
    if (path.endsWith('/git/blobs') && body.encoding === 'base64') {
      const sha = id(`blob ${this.blobs.size}`)
      this.blobs.set(sha, Buffer.from(body.content, 'base64'))
      return send(201, { sha })
    }
    if (path.endsWith('/git/trees')) {
      const sha = id(`tree ${this.trees.size}`)
      type Entry = { path: string; content: string } & { path: string; sha?: string }
      const [uploaded, written] = [body.tree.filter((entry: Entry) => entry.sha), body.tree.filter((entry: Entry) => !entry.sha)] as [Entry[], Entry[]]
      if (uploaded.some(entry => !this.blobs.has(entry.sha!))) return send(422, { message: 'tree.sha is not a valid blob' })
      this.trees.set(sha, new Map(written.map(entry => [entry.path, entry.content])))
      this.placed.set(sha, new Map(uploaded.map(entry => [entry.path, this.blobs.get(entry.sha!)!])))
      return send(201, { sha })
    }
    if (path.endsWith('/git/commits')) {
      const sha = id(`commit ${this.commits.size}`)
      this.commits.set(sha, { parent: body.parents[0], message: body.message, tree: body.tree })
      return send(201, { sha })
    }
    const commit = path.endsWith('/git/refs/heads/main') && body.force === false && this.commits.get(body.sha)
    if (!commit) return send(404, {})
    if (commit.parent !== this.commit) return send(422, { message: 'Update is not a fast forward' })
    this.push(commit.message, this.trees.get(commit.tree)!, body.sha)
    for (const [path, content] of this.placed.get(commit.tree)!) this.files.set(path, content)
    send(200, {})
  }

  /** A commit of [files] on the branch, by the web app or by another device. */
  push(message: string, files: Map<string, string>, commit = id(`push ${this.pushed.length}`)): void {
    this.history.set(this.commit, new Map(this.files))
    for (const [path, content] of files) this.files.set(path, Buffer.from(content))
    this.pushed.push({ message, files })
    this.commit = commit
  }
}
