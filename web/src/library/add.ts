/** Adding books (DESIGN.md 8.2): reading a file, uploading it, and the record that describes it. */
import type { Bytes } from '../bytes.ts'
import { assetPath, encryptAsset, MaxAssetBytes, sha256Hex, type AssetReference } from '../crypto/envelope.ts'
import type { Store } from '../store/db.ts'
import type { Connected, Session } from '../sync/connection.ts'
import type { Change } from '../sync/draft.ts'
import type { JsonRecord } from '../sync/snapshot.ts'
import { Details, normalTags, type DetailField } from './books.ts'
import { MaxCoverBytes, redraw, thumbnail } from './covers.ts'
import { epubDetails, noDetails, packagePath, pdfDetails, titleFromFileName, type FileDetails } from './details.ts'

/** Why a file cannot be added. */
export class AddError extends Error {
  readonly reason: 'kind' | 'size' | 'damaged' | 'image'

  constructor(reason: AddError['reason'], options?: ErrorOptions) {
    super(reason, options)
    this.reason = reason
  }
}

export interface ReadFile { format: 'EPUB' | 'PDF'; bytes: Bytes; hash: string; details: FileDetails; cover: Bytes | null }

/** Reads [file]. A book that would not open in the reader is refused here. */
export async function readFile(file: File): Promise<ReadFile> {
  if (file.size > MaxAssetBytes) throw new AddError('size')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const starts = (mark: string) => [...mark].every((letter, index) => bytes[index] === letter.charCodeAt(0))
  const format = starts('PK\x03\x04') ? 'EPUB' : starts('%PDF-') ? 'PDF' : null
  if (!format) throw new AddError('kind')
  const { details, cover } = await (format === 'EPUB' ? readEpub(file) : readPdf(bytes))
  details.title ||= titleFromFileName(file.name)
  for (const field of Object.keys(Details) as DetailField[]) details[field] = details[field].slice(0, Details[field])
  details.tagsCsv = normalTags(details.tagsCsv)
  // A cover that no browser can show is no reason to refuse the book.
  return { format, bytes, hash: await sha256Hex(bytes), details, cover: cover && await readCover(cover).catch(() => null) }
}

/** From the reader's engine, which is not part of the app's own code. */
const engine = (path: string) => import(/* @vite-ignore */ new URL(`${import.meta.env.BASE_URL}engine/foliate/vendor/${path}`, document.baseURI).href)

async function readEpub(file: File): Promise<{ details: FileDetails; cover: Blob | null }> {
  try {
    const { configure, ZipReader, BlobReader, BlobWriter, TextWriter } = await engine('zip.js')
    configure({ useWebWorkers: false })
    const entries = new Map<string, any>((await new ZipReader(new BlobReader(file)).getEntries()).map((entry: any) => [entry.filename, entry]))
    const xml = async (path: string) => {
      const parsed = new DOMParser().parseFromString(await entries.get(path).getData(new TextWriter()), 'application/xml')
      if (parsed.getElementsByTagName('parsererror').length) throw new Error(`${path} is damaged`)
      return parsed
    }
    const path = packagePath(await xml('META-INF/container.xml'))!
    const { details, cover } = epubDetails(await xml(path))
    // As it is written, which is all that Android looks for, or else as the address that it is.
    const folder = path.slice(0, path.lastIndexOf('/') + 1)
    const image = cover === null ? null : entries.get(folder + cover) ?? entries.get(decodeURIComponent(new URL(cover, `https://book/${folder}`).pathname.slice(1)))
    return { details, cover: image ? await image.getData(new BlobWriter()).catch(() => null) : null }
  } catch (cause) {
    throw new AddError('damaged', { cause })
  }
}

const PdfCoverWidth = 600

/** The first page is the cover. One that needs a password is added without. */
async function readPdf(bytes: Bytes): Promise<{ details: FileDetails; cover: Blob | null }> {
  await engine('pdfjs/pdf.mjs')
  const { pdfjsLib } = globalThis as any
  const address = (path: string) => new URL(`${import.meta.env.BASE_URL}engine/foliate/vendor/pdfjs/${path}`, document.baseURI).href
  pdfjsLib.GlobalWorkerOptions.workerSrc = address('pdf.worker.mjs')
  const details = { ...noDetails, ...pdfDetails(bytes) }
  const task = pdfjsLib.getDocument({
    data: bytes.slice(), // it takes what it is given away to its worker
    cMapUrl: address('cmaps/'), standardFontDataUrl: address('standard_fonts/'), isEvalSupported: false,
  })
  try {
    const pdf = await task.promise.catch((cause: Error) => {
      if (cause.name === 'PasswordException') return null
      throw new AddError('damaged', { cause })
    })
    if (!pdf) return { details, cover: null }
    const page = await pdf.getPage(1)
    const { width } = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: PdfCoverWidth / width })
    const canvas = document.createElement('canvas')
    canvas.width = PdfCoverWidth
    canvas.height = Math.min(Math.max(Math.round(viewport.height), 1), PdfCoverWidth * 4)
    await page.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport, background: '#fff' }).promise
    return { details, cover: await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85)) }
  } catch (error) {
    if (error instanceof AddError) throw error
    return { details, cover: null }
  } finally {
    void task.destroy()
  }
}

const CoverHeight = 1600
const signatures = ['\xff\xd8\xff', '\x89PNG', 'GIF8', 'RIFF']

/** An image as it can be a cover on every device: as it is, or drawn anew when it is too large or of a rare kind. */
export async function readCover(image: Blob): Promise<Bytes> {
  if (image.size > MaxAssetBytes) throw new AddError('size')
  try {
    const bytes = new Uint8Array(await image.arrayBuffer())
    const known = signatures.some(mark => [...mark].every((letter, index) => bytes[index] === letter.charCodeAt(0)))
    const drawn = await redraw(bytes, CoverHeight)
    return known && bytes.length <= MaxCoverBytes ? bytes : drawn
  } catch (cause) {
    throw new AddError('image', { cause })
  }
}

// ---- Uploading ----

export interface Uploaded { asset: AssetReference; /** What GitHub calls it. */ sha: string }

/**
 * Encrypts [files] and uploads them. No device sees them until a commit names them, so stopping leaves nothing behind.
 * [onProgress] gets a fraction of the whole.
 */
export async function upload(
  { github, passphrase }: Connected, files: readonly Bytes[], onProgress: (fraction: number) => void, signal: AbortSignal,
): Promise<(Uploaded & { envelope: Bytes })[]> {
  const total = files.reduce((sum, { length }) => sum + length, 0)
  const done: (Uploaded & { envelope: Bytes })[] = []
  let before = 0
  for (const file of files) {
    const { asset, envelope } = await encryptAsset(file, passphrase)
    signal.throwIfAborted()
    const sha = await github.upload(envelope, fraction => onProgress((before + fraction * file.length) / total), signal)
    before += file.length
    done.push({ asset, sha, envelope })
  }
  return done
}

/** The reference to a file that is only in this browser. It gets a new one when it is encrypted and uploaded. */
const localAsset = async (file: Bytes): Promise<AssetReference> => ({ id: crypto.randomUUID().replaceAll('-', ''), sha256: await sha256Hex(file), sizeBytes: file.length })

/** The change that adds a book with these files. They are kept in this browser too, as if they had been opened here. */
export async function addFile(
  store: Store, session: Session, { format, bytes, cover }: ReadFile, details: FileDetails,
  onProgress: (fraction: number) => void, signal: AbortSignal,
): Promise<Change> {
  if (session.local) {
    const [fileAsset, coverAsset] = [await localAsset(bytes), cover && await localAsset(cover)]
    signal.throwIfAborted()
    const change = newBook(details, { format, fileHash: fileAsset.sha256, fileAsset, ...coverAsset && { coverAsset, coverAvailableLocally: true } }, Date.now())
    await store.putChanges(session.github.id, [change], new Map([[fileAsset.id, bytes], ...coverAsset ? [[coverAsset.id, cover!] as const] : []]))
    if (coverAsset) await keepThumbnail(store, session.github.id, coverAsset, cover!)
    // Not waited for: Firefox asks the user, and the book is here whatever the answer is.
    void navigator.storage.persist?.().catch(() => false)
    return change
  }
  const [file, image] = await upload(session, cover ? [bytes, cover] : [bytes], onProgress, signal)
  const { id } = session.github
  // Without room for them they are downloaded when they are needed.
  await store.putFile(id, file!.asset.id, file!.envelope).catch(() => undefined)
  if (image) await keepThumbnail(store, id, image.asset, cover!)
  signal.throwIfAborted()
  const at = Date.now()
  const asset = (uploaded: Uploaded) => ({ ...uploaded.asset, uploadedAt: at })
  return newBook(details, {
    format, fileHash: file!.asset.sha256, fileAsset: asset(file!), ...image && { coverAsset: asset(image), coverAvailableLocally: true },
  }, at, [file!, ...image ? [image] : []])
}

export async function changeCover(
  store: Store, session: Session, book: string, image: Bytes, onProgress: (fraction: number) => void, signal: AbortSignal, stamp: () => number,
): Promise<Change> {
  if (session.local) {
    const asset = await localAsset(image)
    const at = stamp()
    const change: Change = { kind: 'cover', at, book, asset: { ...asset, uploadedAt: at }, blobs: {} }
    await store.putChanges(session.github.id, [change], new Map([[asset.id, image]]))
    await keepThumbnail(store, session.github.id, asset, image)
    return change
  }
  const { asset, sha } = (await upload(session, [image], onProgress, signal))[0]!
  await keepThumbnail(store, session.github.id, asset, image)
  signal.throwIfAborted()
  const at = stamp()
  return { kind: 'cover', at, book, asset: { ...asset, uploadedAt: at }, blobs: { [assetPath(asset)]: sha } }
}

const keepThumbnail = async (store: Store, repository: string, asset: AssetReference, image: Bytes) =>
  thumbnail(image).then(small => store.putCover(repository, asset.id, small)).catch(() => undefined)

/** A record as newLocalBookEntity of BookRepositoryImpl.kt makes it. What it does not know is left out, which reads as null. */
export function newBook(details: FileDetails, more: JsonRecord, at: number, files: readonly Uploaded[] = []): Change {
  const id = `book-${crypto.randomUUID()}`
  const known = Object.fromEntries(Object.entries({ ...details, ...more }).filter(([, value]) => value !== '' && value !== undefined && value !== null))
  return {
    kind: 'book', at, book: id, blobs: Object.fromEntries(files.map(({ asset, sha }) => [assetPath(asset), sha])),
    record: {
      syncId: id, fileAvailability: 'LOCAL', fileAvailableLocally: true, coverAvailableLocally: false, readingPercent: 0, rating: 0,
      isDeleted: false, totalReadingSeconds: 0, readNextPinned: false, readingDisposition: 'ACTIVE', createdAt: at, updatedAt: at, ...known,
    },
  }
}
