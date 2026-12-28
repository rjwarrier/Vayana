/** Getting the offline dictionary and removing it. It is kept in this browser only, for every library. */
import { useEffect, useRef, useState } from 'preact/hooks'
import { readAtMost, type Bytes } from '../bytes.ts'
import { DictionaryError, MostZipBytes, readWordNet, WordNetBytes, WordNetFile, WordNetSite } from '../library/wordnet.ts'
import type { Store } from '../store/db.ts'
import { text } from '../text.ts'
import { NewTabLink, Problem, Status, useWork } from './parts.tsx'

/** Whether this build has the dictionary beside it: see scripts/dictionary.mjs. */
declare const __DICTIONARY__: boolean

const listeners = new Set<() => void>()
const changed = () => { for (const listener of listeners) listener() }

/** How many words it has. Null when there is none, and undefined until that is known. */
export function useOfflineDictionary(store: Store): number | null | undefined {
  const [words, setWords] = useState<number | null>()
  useEffect(() => {
    let gone = false
    const read = () => void store.dictionary().catch(() => null).then(found => { if (!gone) setWords(found) })
    listeners.add(read)
    read()
    return () => {
      gone = true
      listeners.delete(read)
    }
  }, [store])
  return words
}

async function download(): Promise<Bytes> {
  const failed = () => new DictionaryError(text.dictionary.offline.failed)
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}${WordNetFile}`, { cache: 'no-store' })
    if (!response.ok) throw failed()
    return await readAtMost(response.body as ReadableStream<Bytes>, MostZipBytes, failed)
  } catch {
    throw failed()
  }
}
async function install(store: Store, zip: Bytes): Promise<void> {
  const dictionary = await readWordNet(zip).catch(error => {
    throw error instanceof DictionaryError ? new DictionaryError(text.dictionary.offline.refused) : error
  })
  await store.putDictionary(dictionary)
  changed()
}

/** The ways to get it: from this site, or a file that the user has. */
export function GetDictionary({ store }: { store: Store }) {
  const words = text.dictionary.offline
  const { busy, problem, run } = useWork()
  const picker = useRef<HTMLInputElement>(null)
  return (
    <>
      <p class="hint">{words.about}</p>
      <Problem error={problem} />
      <div class="actions">
        {__DICTIONARY__ && <button type="button" disabled={busy} onClick={() => void run(async () => install(store, await download()))}>{words.download(text.size(WordNetBytes))}</button>}
        <button type="button" class="quiet" disabled={busy} onClick={() => picker.current!.click()}>{words.choose}</button>
      </div>
      <input ref={picker} type="file" hidden accept=".zip" aria-label={words.choose} onChange={event => {
        const input = event.currentTarget
        const file = input.files?.[0]
        input.value = '' // so that the same file can be chosen again
        if (file) void run(async () => {
          if (file.size > MostZipBytes) throw new DictionaryError(words.refused)
          await install(store, new Uint8Array(await file.arrayBuffer()))
        })
      }} />
      <Status>{busy && words.busy}</Status>
      <p class="hint">{words.chooseHint} <NewTabLink href={WordNetSite}>{words.site}</NewTabLink></p>
    </>
  )
}

export function OfflineDictionary({ store }: { store: Store }) {
  const words = text.dictionary.offline
  const installed = useOfflineDictionary(store)
  const { busy, problem, run } = useWork()
  if (installed === undefined) return null
  if (installed === null) return <GetDictionary store={store} />
  return (
    <>
      <p>{words.installed(installed)}</p>
      <p class="hint">{words.use}</p>
      <Problem error={problem} />
      <div class="actions">
        <button type="button" class="quiet" disabled={busy} onClick={() => void run(async () => {
          await store.removeDictionary()
          changed()
        })}>{words.remove}</button>
      </div>
    </>
  )
}
