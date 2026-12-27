/** The user's repository through api.github.com (DESIGN.md 6.3 and 6.4). It only ever adds commits to the branch. */
import { readAtMost, type Bytes } from '../bytes.ts'

export interface Repository { owner: string; repository: string; branch: string; token: string }

export type GitHubProblem =
  | 'setup' | 'token' | 'forbidden' | 'read-only' | 'missing' | 'branch' | 'empty' | 'rate-limit' | 'offline' | 'server' | 'too-large'

const Messages: Record<GitHubProblem, string> = {
  setup: 'The repository details are not valid',
  token: 'GitHub did not accept the token. It may have expired or been revoked',
  forbidden: 'The token is not allowed to read this repository',
  'read-only': 'The token may only read. To send changes, it needs “Contents: Read and write”',
  missing: 'GitHub could not find this. Check the owner and repository names, and that the token includes this repository',
  branch: 'This repository has no branch with that name',
  empty: 'There is no Vayana library in this repository yet. Run a full sync from the Android app first',
  'rate-limit': 'GitHub is limiting requests for now',
  offline: 'GitHub could not be reached',
  server: 'GitHub had a problem. Try again shortly',
  'too-large': 'The file is larger than Vayana allows',
}

export class GitHubError extends Error {
  readonly reason: GitHubProblem
  /** For a rate limit: when to try again. */
  readonly retryAt: number | null
  status: number | null = null

  constructor(reason: GitHubProblem, retryAt: number | null = null, options?: ErrorOptions) {
    super(Messages[reason], options)
    this.name = 'GitHubError'
    this.reason = reason
    this.retryAt = retryAt
  }
}

/** The same limits as the Kindle's P.repository, so details that work there work here. */
export function checkRepository({ owner, repository, branch, token }: Repository): void {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(owner) || !/^(?!\.{1,2}$)[A-Za-z0-9_.-]{1,100}$/.test(repository) ||
    !/^(?!.*(?:\.\.|\/\/))[A-Za-z0-9_./-]{1,255}$/.test(branch) || !/^[\x21-\x7e]{1,1024}$/.test(token)) {
    throw new GitHubError('setup')
  }
}

function shaOf(answer: unknown): string {
  const sha = (answer as { sha?: unknown } | undefined)?.sha
  if (typeof sha !== 'string' || !/^[0-9a-f]{40,64}$/.test(sha)) throw new GitHubError('server')
  return sha
}

/** For the largest book on a connection of 1 Mbit/s. */
const UploadTimeout = 15 * 60_000

const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/')

export class GitHub {
  /** Tells this repository and branch from any other. */
  readonly id: string
  private readonly root: string
  private readonly branch: string
  private readonly token: string

  constructor(repository: Repository, api = 'https://api.github.com') {
    checkRepository(repository)
    this.root = `${api}/repos/${repository.owner}/${repository.repository}`
    this.id = `${repository.owner}/${repository.repository}@${repository.branch}`
    this.branch = repository.branch
    this.token = repository.token
  }

  /** Whether strangers can see the repository, and whether the token may write to it. */
  async access(): Promise<{ isPublic: boolean; canWrite: boolean }> {
    const answer = await (await this.request('')).json() as { private?: boolean; permissions?: { push?: boolean } }
    return { isPublic: answer.private !== true, canWrite: answer.permissions?.push === true }
  }

  /** The branch's newest commit, or null when it is still the one [etag] came with. That answer is free of charge. */
  async head(etag: string | null = null): Promise<{ commit: string; etag: string | null } | null> {
    const response = await this.request(`/git/ref/heads/${encodePath(this.branch)}`, etag ? { 'If-None-Match': etag } : {})
    if (response.status === 304) return null
    const commit = (await response.json() as { object?: { sha?: unknown } }).object?.sha
    if (typeof commit !== 'string' || !/^[0-9a-f]{40,64}$/.test(commit)) throw new GitHubError('server')
    return { commit, etag: response.headers.get('etag') }
  }

  /** A file as it was at [commit], so that several reads always belong together. */
  async file(path: string, commit: string, maxBytes: number): Promise<Bytes> {
    const response = await this.request(
      `/contents/${encodePath(path)}?ref=${commit}`, { Accept: 'application/vnd.github.raw+json' })
    const tooLarge = () => new GitHubError('too-large')
    if (Number(response.headers.get('content-length')) > maxBytes) {
      await response.body?.cancel()
      throw tooLarge()
    }
    try {
      return await readAtMost(response.body as ReadableStream<Bytes>, maxBytes, tooLarge)
    } catch (error) {
      throw error instanceof GitHubError ? error : new GitHubError('offline', null, { cause: error })
    }
  }

  /** The names of the files in a folder at [commit]. A folder that does not exist has none. */
  async names(folder: string, commit: string): Promise<string[]> {
    try {
      const entries: unknown = await (await this.request(`/contents/${encodePath(folder)}?ref=${commit}`)).json()
      return Array.isArray(entries) ? entries.map(entry => String(entry?.name)) : []
    } catch (error) {
      if (error instanceof GitHubError && error.reason === 'missing') return []
      throw error
    }
  }

  /**
   * Uploads a file and returns GitHub's name for it. It is in no folder until a commit puts it there. fetch cannot
   * say how far an upload is, so this is the one request made in another way.
   */
  upload(content: Bytes, onProgress: (fraction: number) => void, signal: AbortSignal): Promise<string> {
    return new Promise((resolve, reject) => {
      signal.throwIfAborted()
      const request = new XMLHttpRequest()
      const stop = () => request.abort()
      request.open('POST', `${this.root}/git/blobs`)
      for (const [name, value] of Object.entries(this.headers({ 'Content-Type': 'application/json' }))) request.setRequestHeader(name, value)
      request.timeout = UploadTimeout
      request.upload.onprogress = ({ loaded, total }) => { if (total) onProgress(loaded / total) }
      request.onload = () => {
        const answer = { status: request.status, headers: { get: (name: string) => request.getResponseHeader(name) } }
        try {
          if (request.status === 403 || request.status === 404) throw refusal(problem(answer))
          if (request.status !== 201) throw problem(answer)
          resolve(shaOf(JSON.parse(request.responseText)))
        } catch (error) {
          reject(error instanceof GitHubError ? error : new GitHubError('server'))
        }
      }
      request.onerror = request.ontimeout = () => reject(new GitHubError('offline'))
      request.onabort = () => reject(signal.reason)
      request.onloadend = () => signal.removeEventListener('abort', stop)
      signal.addEventListener('abort', stop)
      request.send(new Blob(['{"encoding":"base64","content":"', ...base64(content), '"}']))
    })
  }

  /**
   * Adds a commit with [files] on top of [parent], and with uploaded [blobs] at their paths. No branch points to it yet,
   * so no device sees it.
   */
  async commit(
    parent: string, files: ReadonlyMap<string, string>, message: string, blobs: ReadonlyMap<string, string> = new Map(),
  ): Promise<string> {
    const { tree } = await (await this.request(`/git/commits/${parent}`)).json() as { tree?: { sha?: unknown } }
    const entries = [
      ...[...files].map(([path, content]) => ({ path, mode: '100644', type: 'blob', content })),
      ...[...blobs].map(([path, sha]) => ({ path, mode: '100644', type: 'blob', sha })),
    ]
    const added = shaOf(await this.write('POST', '/git/trees', { base_tree: shaOf(tree), tree: entries }))
    return shaOf(await this.write('POST', '/git/commits', { message, tree: added, parents: [parent] }))
  }

  /**
   * Moves the branch to [commit]. False when it has moved on in the meantime: then nothing has changed.
   * After an 'offline' or 'server' problem it is not known whether the branch moved.
   */
  async advance(commit: string): Promise<boolean> {
    try {
      await this.write('PATCH', `/git/refs/heads/${encodePath(this.branch)}`, { sha: commit, force: false })
      return true
    } catch (error) {
      if (error instanceof GitHubError && error.status !== null && [409, 422].includes(error.status)) return false
      throw error
    }
  }

  private async write(method: string, path: string, body: object): Promise<unknown> {
    try {
      const response = await this.request(path, { 'Content-Type': 'application/json' }, method, JSON.stringify(body))
      return await response.json().catch(cause => { throw new GitHubError('offline', null, { cause }) })
    } catch (error) {
      throw refusal(error)
    }
  }

  private readonly headers = (more: Record<string, string>) => ({
    Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...more, Authorization: `Bearer ${this.token}`,
  })

  private async request(path: string, headers: Record<string, string> = {}, method = 'GET', body?: string): Promise<Response> {
    let response: Response
    try {
      response = await fetch(this.root + path, {
        method,
        body,
        // GitHub marks answers as cacheable for a minute, which could hand back an old branch head.
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(120_000),
        headers: this.headers(headers),
      })
    } catch (error) {
      throw new GitHubError('offline', null, { cause: error })
    }
    if (response.ok || response.status === 304) return response
    await response.body?.cancel()
    throw Object.assign(problem(response), { status: response.status })
  }
}

/** GitHub answers "forbidden" or "not found" when the token may not write, and the repository was read a moment ago. */
const refusal = (error: unknown) =>
  error instanceof GitHubError && (error.reason === 'forbidden' || error.reason === 'missing') ? new GitHubError('read-only') : error

/** In pieces, so that a large book is never one long string in memory. */
function* base64(bytes: Bytes): Generator<string> {
  const Piece = 3 * 8192
  for (let at = 0; at < bytes.length; at += Piece) yield btoa(String.fromCharCode(...bytes.subarray(at, at + Piece)))
}

function problem({ status, headers }: { status: number; headers: Pick<Headers, 'get'> }): GitHubError {
  const retryAfter = Number(headers.get('retry-after'))
  const spent = headers.get('x-ratelimit-remaining') === '0'
  if (status === 429 || (status === 403 && (retryAfter > 0 || spent))) {
    const reset = spent ? Number(headers.get('x-ratelimit-reset')) * 1000 : 0
    // Without a time, GitHub asks to wait at least a minute.
    return new GitHubError('rate-limit', retryAfter > 0 ? Date.now() + retryAfter * 1000 : reset || Date.now() + 60_000)
  }
  if (status === 401) return new GitHubError('token')
  if (status === 403) return new GitHubError('forbidden')
  if (status === 404) return new GitHubError('missing')
  if (status === 409) return new GitHubError('empty')
  return new GitHubError('server')
}
