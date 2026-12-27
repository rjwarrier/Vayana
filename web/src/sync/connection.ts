/** Connecting this browser to a repository, and keeping its token locked (DESIGN.md 4.2 and 4.3). */
import type { Bytes } from '../bytes.ts'
import {
  assetPath, decryptAsset, decryptEnvelope, encryptEnvelope, EnvelopeError, EnvelopeOverhead, SetupFileAad,
  type AssetReference,
} from '../crypto/envelope.ts'
import type { SavedConnection, Store } from '../store/db.ts'
import { text } from '../text.ts'
import { checkRepository, GitHub, GitHubError, type Repository } from './github.ts'
import { libraryOf, loadLibrary, withChanges, type Library } from './library.ts'
import { carry, emptyLibrary, Here, type LocalSession } from './local.ts'
import { pull, type OnStep } from './pull.ts'
import { isRecord, type JsonRecord } from './snapshot.ts'

const TokenAad = 'vayana.web.token.v1'
const MaxTokenBytes = 1024
const MaxSetupBytes = 64 * 1024

export type ConnectionProblem = keyof typeof text.connectionProblems

export class ConnectionError extends Error {
  readonly reason: ConnectionProblem

  constructor(reason: ConnectionProblem) {
    super(text.connectionProblems[reason])
    this.name = 'ConnectionError'
    this.reason = reason
  }
}

/** What an unlocked browser works with. */
export interface Connected { local?: undefined; connection: SavedConnection; github: GitHub; passphrase: CryptoKey }
export type Session = Connected | LocalSession

/** The repository in a setup file exported by Android. The device name in it is the phone's, so it is left out. */
export async function readSetupFile(file: Blob, passphrase: CryptoKey): Promise<Repository> {
  if (file.size > MaxSetupBytes + EnvelopeOverhead) throw new ConnectionError('notSetupFile')
  let plaintext: Bytes
  try {
    plaintext = await decryptEnvelope(new Uint8Array(await file.arrayBuffer()), passphrase, SetupFileAad, MaxSetupBytes)
  } catch (error) {
    if (!(error instanceof EnvelopeError)) throw error
    throw new ConnectionError(error.reason === 'locked' ? 'setupPassphrase' : 'notSetupFile')
  }
  let document: unknown
  try {
    document = JSON.parse(new TextDecoder().decode(plaintext))
  } catch {
    throw new ConnectionError('notSetupFile')
  }
  if (!isRecord(document) || document.format !== 'vayana.github-sync-settings') throw new ConnectionError('notSetupFile')
  if (document.formatVersion !== 1) throw new ConnectionError('newerSetupFile')
  const settings = isRecord(document.settings) ? document.settings : {}
  const value = (key: string) => String(settings[key] ?? '').trim()
  const repository = {
    owner: value('sync.github_owner'),
    repository: value('sync.github_repository'),
    branch: value('sync.github_branch') || 'main',
    token: value('sync.github_token'),
  }
  try {
    checkRepository(repository)
  } catch {
    throw new ConnectionError('incompleteSetupFile')
  }
  return repository
}

/** The same limits as the Kindle's P.deviceName. */
export function checkDeviceName(name: string): string {
  const clean = name.replace(/\s+/g, ' ').trim()
  if (!clean || new TextEncoder().encode(clean).length > 120 || /\p{Cc}/u.test(clean)) {
    throw new ConnectionError('deviceName')
  }
  return clean
}

/**
 * The file an Android device of this name publishes, by the rule of syncPathSegment in GitHubSyncSettings.kt.
 * Null when nothing of the name is left: Android then uses one shared name, which says nothing about this one.
 */
export function deviceFile(name: string): string | null {
  const segment = name.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80)
  return segment ? `${segment}.json` : null
}

export interface ConnectRequest {
  repository: Repository
  passphrase: CryptoKey
  deviceName: string
  keepUnlocked: boolean
  /** The user has read that strangers can see this repository. */
  allowPublic: boolean
}

/**
 * Checks everything, downloads the library and only then remembers the connection. A library that was only in this browser
 * goes along. After a failure everything is as it was before.
 */
export async function connect(
  store: Store, request: ConnectRequest, api?: string, onStep?: OnStep,
): Promise<{ session: Connected; library: Library }> {
  const { repository, passphrase, keepUnlocked } = request
  const deviceName = checkDeviceName(request.deviceName)
  const github = new GitHub(repository, api)
  if ((await github.access()).isPublic && !request.allowPublic) throw new ConnectionError('publicRepository')
  const head = await github.head().catch(error => {
    // The repository was found a moment ago, so it is the branch that is missing.
    throw error instanceof GitHubError && error.reason === 'missing' ? new GitHubError('branch') : error
  })
  const file = deviceFile(deviceName)
  if (file && (await github.names('vayana/snapshots', head!.commit)).includes(file)) {
    throw new ConnectionError('deviceNameTaken')
  }
  const documents = new Map<string, string>()
  const pulled = (await pull(github, {
    get: path => Promise.resolve(documents.get(path)),
    put: (path, content) => Promise.resolve(void documents.set(path, content)),
  }, null, onStep))!
  const library = libraryOf(pulled.commit, pulled.manifest, pulled.parts)
  await checkPassphrase(github, library, passphrase)
  const connection: SavedConnection = {
    owner: repository.owner,
    repository: repository.repository,
    branch: repository.branch,
    deviceName,
    token: await encryptEnvelope(new TextEncoder().encode(repository.token), passphrase, TokenAad),
    key: keepUnlocked ? passphrase : null,
  }
  onStep?.({ stage: 'save' })
  const saved = { commit: pulled.commit, etag: pulled.etag, manifest: pulled.manifestText, documents }
  await navigator.locks.request('vayana-sync', async () => {
    let moved
    do moved = await store.repository() === Here ? await everythingHere(store, library, deviceName) : null
    while (!await store.connect(github.id, connection, saved, moved))
  })
  return { session: { connection, github, passphrase }, library }
}

/** What is only in this browser, as changes to [library]. */
async function everythingHere(store: Store, library: Library, deviceName: string) {
  const [seen, waiting] = [await store.head(Here), await store.outbox()]
  const local = withChanges(await loadLibrary(store) ?? emptyLibrary(), waiting.map(({ change }) => change))
  return { seen, waiting, changes: carry(local, library, deviceName) }
}

/** A typed passphrase is only known to be right once it opens something. Tries the smallest files, in case one is damaged. */
async function checkPassphrase(github: GitHub, { commit, snapshot }: Library, passphrase: CryptoKey): Promise<void> {
  const assets = snapshot.books.filter(book => book.isDeleted !== true)
    .flatMap((book: JsonRecord) => [book.fileAsset, book.coverAsset]).filter(isRecord) as unknown as AssetReference[]
  let refused = false
  for (const asset of assets.sort((a, b) => a.sizeBytes - b.sizeBytes).slice(0, 3)) {
    try {
      const envelope = await github.file(assetPath(asset), commit, asset.sizeBytes + EnvelopeOverhead)
      await decryptAsset(envelope, asset, passphrase)
      return
    } catch (error) {
      if (error instanceof EnvelopeError) refused ||= error.reason === 'locked'
      else if (!(error instanceof GitHubError && error.reason === 'missing')) throw error
    }
  }
  if (refused) throw new ConnectionError('booksPassphrase')
}

async function openSession(connection: SavedConnection, passphrase: CryptoKey, api?: string): Promise<Connected> {
  const token = new TextDecoder().decode(await decryptEnvelope(connection.token, passphrase, TokenAad, MaxTokenBytes))
  return { connection, github: new GitHub({ ...connection, token }, api), passphrase }
}

/** The session of a browser that was left unlocked, or null when the passphrase is needed. */
export async function resume(connection: SavedConnection, api?: string): Promise<Connected | null> {
  return connection.key && openSession(connection, connection.key, api)
}

export async function unlock(
  store: Store, saved: SavedConnection, passphrase: CryptoKey, keepUnlocked: boolean, api?: string,
): Promise<Connected> {
  const connection = { ...saved, key: keepUnlocked ? passphrase : null }
  try {
    const session = await openSession(connection, passphrase, api)
    if (keepUnlocked) await store.saveConnection(session.github.id, connection)
    return session
  } catch (error) {
    throw error instanceof EnvelopeError ? new ConnectionError('passphrase') : error
  }
}

/** Uses [token] from now on, once GitHub has accepted it. Everything else in this browser stays as it is. */
export async function replaceToken(store: Store, session: Connected, token: string, mustWrite: boolean, api?: string): Promise<Connected> {
  const github = new GitHub({ ...session.connection, token }, api)
  if (!(await github.access()).canWrite && mustWrite) throw new GitHubError('read-only')
  await github.head()
  const connection = {
    ...session.connection, token: await encryptEnvelope(new TextEncoder().encode(token), session.passphrase, TokenAad),
  }
  await store.saveConnection(github.id, connection)
  return { ...session, connection, github }
}

/** Forgets the kept key. The caller must drop its session too. */
export async function lock(store: Store, { connection, github }: Connected): Promise<SavedConnection> {
  const locked = { ...connection, key: null }
  await store.saveConnection(github.id, locked)
  return locked
}
