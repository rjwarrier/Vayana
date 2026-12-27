import { readFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

/** Answers like api.github.com for one repository whose files are tests/golden/library. */
export class FakeGitHub {
  commit = 'a'.repeat(40)
  isPrivate = true
  /** Android devices that have published a full sync. */
  devices: string[] = []
  readonly requests: string[] = []
  /** Files that differ from the golden library; null means the file is gone. */
  readonly files = new Map<string, Buffer | null>()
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
    if (request.headers.authorization !== 'Bearer golden-token-not-real') return void send(401, '{}')
    const path = decodeURIComponent(url.pathname)
    if (path === '/repos/reader/library') {
      return void send(200, JSON.stringify({ private: this.isPrivate, permissions: { push: true } }))
    }
    if (path === '/repos/reader/library/git/ref/heads/main') {
      const etag = `"${this.commit}"`
      if (request.headers['if-none-match'] === etag) return void send(304, '')
      return void send(200, JSON.stringify({ object: { sha: this.commit } }), { etag })
    }
    const file = path.match(/^\/repos\/reader\/library\/contents\/(.+)$/)?.[1]
    if (!file || url.searchParams.get('ref') !== this.commit) return void send(404, '{}')
    if (file === 'vayana/snapshots' && this.devices.length) {
      return void send(200, JSON.stringify(this.devices.map(name => ({ type: 'file', name }))))
    }
    const changed = this.files.get(file)
    const body = changed !== undefined ? changed
      : await readFile(new URL(`golden/library/${file}`, import.meta.url)).catch(() => null)
    send(body ? 200 : 404, body ?? '{}')
  }
}
