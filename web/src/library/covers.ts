/** Covers, fetched and decrypted only once they are on the screen (DESIGN.md 6.2). */
import type { Bytes } from '../bytes.ts'
import { assetPath, decryptAsset, EnvelopeOverhead, isEnvelope, type AssetReference } from '../crypto/envelope.ts'
import type { Store } from '../store/db.ts'
import type { Session } from '../sync/connection.ts'
import { GitHubError } from '../sync/github.ts'

const Parallel = 4
export const MaxCoverBytes = 5 * 1024 * 1024
const ThumbnailHeight = 480

/** A small JPEG of the image. A library of full-size covers would fill the memory of a phone. */
export const thumbnail = (image: Bytes) => redraw(image, ThumbnailHeight)

/** The image as a JPEG of at most this height. */
export async function redraw(image: Bytes, height: number): Promise<Bytes> {
  const bitmap = await createImageBitmap(new Blob([image]))
  try {
    const scale = Math.min(1, height / bitmap.height)
    // Not an OffscreenCanvas: some versions of WebKit do not have one.
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')!
    context.fillStyle = '#fff' // JPEG has no transparency
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const jpeg = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85))
    if (!jpeg) throw new Error('The cover could not be drawn')
    return new Uint8Array(await jpeg.arrayBuffer())
  } finally {
    bitmap.close()
  }
}

export class Covers {
  /** The version of the library whose covers are shown. */
  commit = ''
  private readonly store: Store
  private readonly session: Session
  // ponytail: addresses live until the library closes; free the oldest ones if phones run short of memory.
  private readonly addresses = new Map<string, string>()
  private readonly loading = new Map<string, Promise<string>>()
  private readonly waiting: { asset: AssetReference; signal: AbortSignal; done: (address: string | null) => void }[] = []
  private running = 0
  private pausedUntil = 0
  private closed = false

  constructor(store: Store, session: Session) {
    this.store = store
    this.session = session
  }

  /** The address of a cover that has been loaded before. */
  address(asset: AssetReference): string | undefined {
    return this.addresses.get(asset.id)
  }

  /** Null when the cover cannot be had now, or was scrolled away before its turn came. */
  load(asset: AssetReference, signal: AbortSignal): Promise<string | null> {
    if (this.closed || signal.aborted) return Promise.resolve(null)
    return new Promise(done => {
      this.waiting.push({ asset, signal, done })
      void this.work()
    })
  }

  close(): void {
    this.closed = true
    for (const { done } of this.waiting.splice(0)) done(null)
    for (const address of this.addresses.values()) URL.revokeObjectURL(address)
    this.addresses.clear()
  }

  private async work(): Promise<void> {
    if (this.running >= Parallel) return
    this.running++
    // The newest first: that is where the user has scrolled to.
    for (let next = this.waiting.pop(); next; next = this.waiting.pop()) {
      const { asset, signal, done } = next
      if (signal.aborted) {
        done(null)
        continue
      }
      let loading = this.loading.get(asset.id)
      if (!loading) this.loading.set(asset.id, loading = this.fetch(asset))
      try {
        const address = await loading
        done(this.closed || signal.aborted ? null : address)
      } catch (error) {
        // The book keeps its plain cover, and is tried again when it next comes on the screen.
        if (error instanceof GitHubError) this.pausedUntil = error.retryAt ?? this.pausedUntil
        done(null)
      } finally {
        this.loading.delete(asset.id)
      }
    }
    this.running--
  }

  private async fetch(asset: AssetReference): Promise<string> {
    const known = this.addresses.get(asset.id)
    if (known) return known
    const path = assetPath(asset)
    let small = await this.store.cover(asset.id)
    if (!small) {
      const { github, passphrase } = this.session
      if (Date.now() < this.pausedUntil) throw new GitHubError('rate-limit', this.pausedUntil)
      if (asset.sizeBytes > MaxCoverBytes) throw new GitHubError('too-large')
      const envelope = await this.store.file(asset.id) ?? await github.file(path, this.commit, asset.sizeBytes + EnvelopeOverhead)
      small = await thumbnail(isEnvelope(envelope) ? await decryptAsset(envelope, asset, passphrase!) : envelope)
      await this.store.putCover(github.id, asset.id, small)
    }
    if (this.closed) throw new DOMException('The library was closed', 'AbortError')
    const address = URL.createObjectURL(new Blob([small], { type: 'image/jpeg' }))
    this.addresses.set(asset.id, address)
    return address
  }
}
