/** Getting offline dictionaries, putting them in order and removing them. They are kept in this browser only, for every library. */
import { useEffect, useRef, useState } from 'preact/hooks'
import { readAtMost, type Bytes } from '../bytes.ts'
import { language } from '../language.ts'
import { Folder, MostBytes, offerOf, Offers, type Offered } from '../library/dictionaries.ts'
import { importDictionaries } from '../library/import-dictionary.ts'
import { DictionaryError, type About } from '../library/pack.ts'
import type { Store } from '../store/db.ts'
import { text } from '../text.ts'
import { Icon, NewTabLink, Problem, Status, useWork } from './parts.tsx'

/** The files that this build has beside it: see scripts/dictionary.mjs. */
declare const __DICTIONARIES__: string[]
const offered = Offers.filter(({ file }) => __DICTIONARIES__.includes(file))

const words = text.dictionary.offline
const listeners = new Set<() => void>()
const changed = () => { for (const listener of listeners) listener() }

/** Those that are here, in the user's order. Undefined until that is known. */
export function useDictionaries(store: Store): About[] | undefined {
  const [found, setFound] = useState<About[]>()
  useEffect(() => {
    let gone = false
    const read = () => void store.dictionaries().catch(() => []).then(all => { if (!gone) setFound(all) })
    listeners.add(read)
    read()
    return () => {
      gone = true
      listeners.delete(read)
    }
  }, [store])
  return found
}

function languageName(code: string): string {
  try {
    return new Intl.DisplayNames([language()], { type: 'language' }).of(code) ?? code
  } catch {
    return code
  }
}
/** "English to Tamil", with who made it where there are two for a language, or what a file of the user's own calls itself. */
export function titleOf(name: string): string {
  const offer = offerOf(name)
  if (!offer) return name
  const title = offer.to === 'en' ? words.english : words.englishTo(languageName(offer.to))
  return Offers.some(other => other !== offer && other.to === offer.to) ? `${title} (${offer.credit.split(',')[0]})` : title
}

async function download({ file, bytes }: Offered): Promise<Bytes> {
  const failed = () => new DictionaryError('failed')
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}${Folder}${file}`, { cache: 'no-store' })
    if (!response.ok) throw failed()
    // Some servers unpack it on the way, which makes it several times as large.
    return await readAtMost(response.body as ReadableStream<Bytes>, Math.max(bytes * 20, 1024 * 1024), failed)
  } catch {
    throw failed()
  }
}
async function install(store: Store, files: ReadonlyMap<string, Bytes>): Promise<string[]> {
  const packs = await importDictionaries(files)
  await store.putDictionaries(packs)
  changed()
  return packs.map(({ about }) => titleOf(about.name))
}

/** The dictionaries of this site that are not here yet. [only] those of one language, for a small place. */
export function OfferedDictionaries({ store, installed, only }: { store: Store; installed: readonly About[]; only?: string }) {
  const { busy, problem, run } = useWork()
  const [done, setDone] = useState('')
  const left = offered.filter(({ name, to }) => (!only || to === only) && !installed.some(one => one.name === name))
  return (
    <>
      <Problem error={problem} />
      <ul class="dictionaries">
        {left.map(offer => (
          <li key={offer.name}>
            <span class="words"><b>{titleOf(offer.name)}</b>
              <span class="hint">{[offer.words && words.count(offer.words), text.size(offer.bytes), offer.credit].filter(Boolean).join(' · ')}</span></span>
            <button type="button" class="quiet small" disabled={busy} aria-label={words.installOne(titleOf(offer.name))} onClick={() => void run(async () => {
              setDone('')
              setDone(words.installed(await install(store, new Map([[offer.file, await download(offer)]]))))
            })}>{words.install}</button>
          </li>
        ))}
      </ul>
      <Status>{busy ? words.busy : done}</Status>
    </>
  )
}

function OwnDictionary({ store }: { store: Store }) {
  const { busy, problem, run } = useWork()
  const [done, setDone] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  return (
    <>
      <p class="hint">{words.ownHint}</p>
      <Problem error={problem} />
      <div class="actions"><button type="button" class="quiet" disabled={busy} onClick={() => picker.current!.click()}>{words.choose}</button></div>
      {/* Without a list of endings: phones do not know those of dictionaries and would let nothing be chosen. */}
      <input ref={picker} type="file" hidden multiple aria-label={words.choose} onChange={event => {
        const input = event.currentTarget
        const files = [...input.files ?? []]
        input.value = '' // so that the same file can be chosen again
        if (files.length) void run(async () => {
          setDone('')
          if (files.reduce((sum, { size }) => sum + size, 0) > MostBytes) throw new DictionaryError('large')
          const read = await Promise.all(files.map(async file => [file.name, new Uint8Array(await file.arrayBuffer())] as const))
          setDone(words.installed(await install(store, new Map(read))))
        })
      }} />
      <Status>{busy ? words.busy : done}</Status>
    </>
  )
}

/** For the settings: all of it. */
export function OfflineDictionaries({ store }: { store: Store }) {
  const installed = useDictionaries(store)
  const { problem, run } = useWork()
  const list = useRef<HTMLUListElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  /** The button that was pressed, which moves with its row. */
  const pressed = useRef<{ name: string; by: number } | null>(null)
  useEffect(() => {
    if (!pressed.current) return
    const { name, by } = pressed.current
    pressed.current = null
    const row = [...list.current?.children ?? []].find(one => (one as HTMLElement).dataset.name === name)
    const [up, down] = row?.querySelectorAll<HTMLButtonElement>('.tool') ?? []
    ;[by < 0 ? up : down, by < 0 ? down : up].find(button => button && !button.disabled)?.focus()
  }, [installed])
  if (!installed) return null
  const move = (name: string, by: number) => void run(async () => {
    await store.moveDictionary(name, by)
    pressed.current = { name, by }
    changed()
  })
  return (
    <>
      <h2 ref={heading} tabIndex={-1}>{words.title}</h2>
      <p class="hint">{words.about}</p>
      <Problem error={problem} />
      {installed.length > 0 && (
        <ul class="dictionaries" ref={list} aria-label={words.title}>
          {installed.map(({ name, words: count }, index) => (
            <li key={name} data-name={name}>
              <span class="words"><b>{titleOf(name)}</b>
                <span class="hint">{[words.count(count), offerOf(name)?.credit].filter(Boolean).join(' · ')}</span></span>
              <span class="order">
                {installed.length > 1 && (
                  <>
                    <button type="button" class="tool" disabled={index === 0} aria-label={words.up(titleOf(name))} title={words.up(titleOf(name))} onClick={() => move(name, -1)}><Icon path="M6 15l6-6 6 6" /></button>
                    <button type="button" class="tool" disabled={index === installed.length - 1} aria-label={words.down(titleOf(name))} title={words.down(titleOf(name))} onClick={() => move(name, 1)}><Icon path="M6 9l6 6 6-6" /></button>
                  </>
                )}
                <button type="button" class="quiet small" aria-label={words.removeOne(titleOf(name))} onClick={() => void run(async () => {
                  await store.removeDictionary(name)
                  changed()
                  heading.current?.focus()
                })}>{words.remove}</button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {installed.length > 1 && <p class="hint">{words.order}</p>}
      {offered.some(({ name }) => !installed.some(one => one.name === name)) && <h2>{words.more}</h2>}
      <OfferedDictionaries store={store} installed={installed} />
      <h2>{words.own}</h2>
      <OwnDictionary store={store} />
      {!offered.length && <p class="hint">{words.ownWhere} <NewTabLink href={Offers[0]!.site}>{Offers[0]!.name}</NewTabLink></p>}
    </>
  )
}
