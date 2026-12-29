import type { Bytes } from '../bytes.ts'
import type { DictionaryResult } from './dictionary-worker.ts'
import { DictionaryError, type Pack } from './pack.ts'

/** A worker is kept only for this import; both input files and packed results move without copying their buffers. */
export async function importDictionaries(files: ReadonlyMap<string, Bytes>): Promise<Pack[]> {
  const worker = new Worker(new URL('./dictionary-worker.ts', import.meta.url), { type: 'module' })
  try {
    return await new Promise<Pack[]>((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<DictionaryResult>) => {
        if ('packs' in data) resolve(data.packs)
        else reject(new DictionaryError(data.reason))
      }
      worker.onerror = () => reject(new DictionaryError('refused'))
      worker.onmessageerror = () => reject(new DictionaryError('refused'))
      worker.postMessage(files, [...new Set([...files.values()].map(bytes => bytes.buffer))])
    })
  } finally {
    worker.terminate()
  }
}
