/** The words Android recognised on the pages of a scanned PDF (RecognizedTextSync.kt and OcrSyncArchive.kt). Only read here. */
import type { Bytes } from '../bytes.ts'
import { assetPath, decryptEnvelope, EnvelopeOverhead, sha256Hex, type AssetReference } from '../crypto/envelope.ts'
import type { Store } from '../store/db.ts'
import type { Session } from '../sync/connection.ts'
import { GitHubError } from '../sync/github.ts'
import { isRecord } from '../sync/snapshot.ts'
import { openZip } from '../sync/zip.ts'

const MaxArchive = 32 * 1024 * 1024
const MaxPage = 4 * 1024 * 1024
const MaxPointer = 16 * 1024

const Hash = /^[0-9a-f]{64}$/
/** Under which names a book's text is kept in this browser: what names it, and the text itself, still encrypted. */
export const recognizedIds = (fileHash: string) => [`ocr-pointer:${fileHash}`, `ocr:${fileHash}`] as const

const damaged = () => new Error('The recognised text is damaged')

/** Gives the JSON of a page, counted from 0, or null for a page without. */
export type PageText = (index: number) => Promise<string | null>

export async function openRecognized(envelope: Bytes, pointer: Bytes, fileHash: string, passphrase: CryptoKey | null): Promise<PageText> {
  const asset = assetIn(pointer, fileHash)
  const archive = await decryptEnvelope(envelope, passphrase!, `vayana.ocr.v1:${fileHash}:${asset.id}:${asset.sha256}:${asset.sizeBytes}`, MaxArchive)
  if (archive.length !== asset.sizeBytes || await sha256Hex(archive) !== asset.sha256) throw damaged()
  const files = openZip(archive, MaxPage)
  const read = async (name: string) => {
    const file = files.get(name)
    return file ? new TextDecoder().decode(await file()) : null
  }
  const about: unknown = JSON.parse(await read('book.json') ?? 'null')
  if (!isRecord(about) || about.version !== 1 || about.book !== fileHash) throw damaged()
  return index => read(`${index}.json`)
}

function assetIn(pointer: Bytes, fileHash: string): AssetReference {
  const value: unknown = JSON.parse(new TextDecoder().decode(pointer))
  if (!isRecord(value) || value.version !== 1 || value.bookHash !== fileHash || !isRecord(value.asset)) throw damaged()
  const asset = value.asset as unknown as AssetReference
  assetPath(asset)
  if (asset.sizeBytes > MaxArchive) throw damaged()
  return asset
}

/** Null when nothing was recognised in the book. Without a network, what was fetched before. */
export async function recognizedText(store: Store, { github, passphrase }: Session, fileHash: string, commit: string): Promise<PageText | null> {
  if (!Hash.test(fileHash)) return null
  const [pointerId, textId] = recognizedIds(fileHash)
  const [oldPointer, oldText] = await Promise.all([store.file(pointerId), store.file(textId)])
  let pointer: Bytes
  try {
    pointer = await github.file(`vayana/recognized-text/${fileHash}.json`, commit, MaxPointer)
  } catch (error) {
    if (!(error instanceof GitHubError)) throw error
    if (error.reason === 'missing') {
      if (oldPointer) await store.removeFiles(github.id, [pointerId, textId])
      return null
    }
    if (oldPointer && oldText) return openRecognized(oldText, oldPointer, fileHash, passphrase)
    if (error.reason === 'offline') return null
    throw error
  }
  const asset = assetIn(pointer, fileHash)
  const same = oldPointer && oldText && oldPointer.length === pointer.length && oldPointer.every((byte, index) => byte === pointer[index])
  const text = same ? oldText : await github.file(assetPath(asset), commit, asset.sizeBytes + EnvelopeOverhead)
  const pages = await openRecognized(text, pointer, fileHash, passphrase)
  if (!same) {
    // Without room for it, it can still be used now. The text goes first: a pointer alone would be of no use.
    await store.putFile(github.id, textId, text).then(() => store.putFile(github.id, pointerId, pointer)).catch(() => undefined)
  }
  return pages
}
