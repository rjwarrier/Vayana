/** Dictionary imports can parse hundreds of thousands of entries without blocking the page. */
import type { Bytes } from '../bytes.ts'
import { readDictionaries } from './dictionaries.ts'
import { DictionaryError, type Pack } from './pack.ts'

export type DictionaryResult = { packs: Pack[] } | { reason: DictionaryError['reason'] }

addEventListener('message', async ({ data }: MessageEvent<Map<string, Bytes>>) => {
  let result: DictionaryResult
  try {
    result = { packs: await readDictionaries(data) }
  } catch (error) {
    result = { reason: error instanceof DictionaryError ? error.reason : 'refused' }
  }
  const transfer = 'packs' in result ? result.packs.flatMap(({ parts }) => [...parts.values()].map(bytes => bytes.buffer)) : []
  postMessage(result, { transfer })
})
