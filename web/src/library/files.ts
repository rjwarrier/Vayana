/** The file of a book: from this browser if it was opened before, else from GitHub. */
import { assetPath, decryptAsset, EnvelopeOverhead, MaxAssetBytes } from '../crypto/envelope.ts'
import type { Store } from '../store/db.ts'
import type { Session } from '../sync/connection.ts'
import { GitHubError } from '../sync/github.ts'
import type { Book } from './books.ts'

/** The file is not what the library says it is. */
export class BookFileError extends Error {}

const startsWith = (bytes: Uint8Array, mark: string) => [...mark].every((letter, index) => bytes[index] === letter.charCodeAt(0))

/** [commit] is the version of the library that names the file. */
export async function bookFile(store: Store, { github, passphrase }: Session, book: Book, commit: string): Promise<Blob> {
  const asset = book.file!
  if (asset.sizeBytes > MaxAssetBytes) throw new GitHubError('too-large')
  const path = assetPath(asset)
  const saved = await store.file(asset.id)
  const envelope = saved ?? await github.file(path, commit, asset.sizeBytes + EnvelopeOverhead)
  const bytes = await decryptAsset(envelope, asset, passphrase)
  // The engine goes by the content, and would show other kinds of book without making them safe first.
  const type = startsWith(bytes, 'PK\x03\x04') ? 'application/epub+zip' : startsWith(bytes, '%PDF-') ? 'application/pdf' : null
  if (!type) throw new BookFileError()
  // Kept as it came, encrypted. Without room for it the book can still be read now.
  if (!saved) await store.putFile(github.id, asset.id, envelope).catch(() => undefined)
  return new Blob([bytes], { type })
}
