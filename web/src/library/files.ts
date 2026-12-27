/** The file of a book: from this browser if it was opened before, else from GitHub. */
import { assetPath, decryptAsset, EnvelopeOverhead, isEnvelope, MaxAssetBytes } from '../crypto/envelope.ts'
import { keepPdfCode } from '../offline.ts'
import type { Store } from '../store/db.ts'
import type { Session } from '../sync/connection.ts'
import { GitHubError } from '../sync/github.ts'
import type { Book } from './books.ts'
import { recognizedText } from './recognized.ts'

/** The file is not what the library says it is. */
export class BookFileError extends Error {}

const startsWith = (bytes: Uint8Array, mark: string) => [...mark].every((letter, index) => bytes[index] === letter.charCodeAt(0))

/**
 * [commit] is the version of the library that names the file. With [keep], a browser without room for it is a failure.
 */
export async function bookFile(
  store: Store, { github, passphrase }: Session, book: Book, commit: string, keep = false,
): Promise<Blob> {
  const asset = book.file!
  if (asset.sizeBytes > MaxAssetBytes) throw new GitHubError('too-large')
  const path = assetPath(asset)
  const saved = await store.file(asset.id)
  const envelope = saved ?? await github.file(path, commit, asset.sizeBytes + EnvelopeOverhead)
  const bytes = isEnvelope(envelope) ? await decryptAsset(envelope, asset, passphrase!) : envelope
  // The engine goes by the content, and would show other kinds of book without making them safe first.
  const type = startsWith(bytes, 'PK\x03\x04') ? 'application/epub+zip' : startsWith(bytes, '%PDF-') ? 'application/pdf' : null
  if (!type) throw new BookFileError()
  // Kept as it came, encrypted. Without room for it the book can still be read now.
  if (!saved) await store.putFile(github.id, asset.id, envelope).catch(error => { if (keep) throw error })
  if (type === 'application/pdf') {
    const code = keepPdfCode()
    if (keep) await code
    else code.catch(() => undefined)
  }
  return new Blob([bytes], { type })
}

/** Makes [book] readable without a network, and asks the browser not to clear it away. */
export async function keepBook(store: Store, session: Session, book: Book, commit: string): Promise<void> {
  const file = await bookFile(store, session, book, commit, true)
  // A scanned book can be read without its recognised text too.
  if (file.type === 'application/pdf') await recognizedText(store, session, book.fileHash, commit).catch(() => null)
  // Not waited for: Firefox asks the user, and the book is here whatever the answer is.
  void navigator.storage.persist?.().catch(() => false)
}
