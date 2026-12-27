import { GitHubError, type GitHub } from './github.ts'
import { parseManifest, parseParts, type Manifest, type Parts } from './snapshot.ts'
import { MaxSliceBytes, unzipSlice } from './zip.ts'

export const ManifestPath = 'vayana/snapshot-latest.json'
const Parallel = 4

/** Slice texts by path. A slice file is never rewritten, so one that was read once stays good. */
export interface SliceCache {
  get(path: string): Promise<string | undefined>
  put(path: string, text: string): Promise<void>
}

export interface Pulled {
  commit: string
  etag: string | null
  manifest: Manifest
  manifestText: string
  /** The slices as they are in the repository, by slice. */
  texts: Map<string, string>
  parts: Parts
}

/** What a sync is doing, for who watches it. [done] of [total] files or requests. */
export interface Step { stage: 'prepare' | 'read' | 'send' | 'save'; done?: number; total?: number; /** What is counted are books and covers. */ files?: boolean }
export type OnStep = (step: Step) => void

const decode = (bytes: BufferSource) => new TextDecoder('utf-8', { fatal: true }).decode(bytes)

/**
 * The library as it is now, or null when nothing changed since [etag]. Everything is read at one commit, so a publish
 * happening meanwhile cannot mix two versions. Any failure throws: the caller keeps showing what it had.
 */
export async function pull(github: GitHub, cache: SliceCache, etag: string | null = null, onStep: OnStep = () => undefined): Promise<Pulled | null> {
  onStep({ stage: 'read' })
  const head = await github.head(etag)
  if (!head) return null
  const manifestText = decode(await github.file(ManifestPath, head.commit, MaxSliceBytes).catch(error => {
    throw error instanceof GitHubError && error.reason === 'missing' ? new GitHubError('empty') : error
  }))
  const manifest = parseManifest(manifestText)
  const texts = new Map<string, string>()
  const waiting = [...manifest.paths]
  const worker = async () => {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      const [key, path] = next
      let text = await cache.get(path)
      if (text === undefined) {
        const bytes = await github.file(path, head.commit, MaxSliceBytes)
        text = path.endsWith('.zip') ? await unzipSlice(bytes) : decode(bytes)
        await cache.put(path, text)
      }
      texts.set(key, text)
      onStep({ stage: 'read', done: texts.size, total: manifest.paths.size })
    }
  }
  try {
    await Promise.all(Array.from({ length: Parallel }, worker))
  } finally {
    waiting.length = 0 // after a failure the other workers must not go on downloading
  }
  return { ...head, manifest, manifestText, texts, parts: parseParts(manifest, texts) }
}
