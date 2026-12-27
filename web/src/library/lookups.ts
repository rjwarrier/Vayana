/** Words that were looked up, counted for each device, with the rules of WordLookupStatRepositoryImpl.kt and LearnWordsViewModel.kt. */
import type { Change } from '../sync/draft.ts'
import { isRecord, type JsonRecord } from '../sync/snapshot.ts'

export interface LookedUp {
  word: string
  /** On all devices together. */
  count: number
  at: number
  /** On each device, by its name. */
  devices: ReadonlyMap<string, number>
}

/** Android drops a longer word or name. */
const MostLetters = 120
export const lookupGrave = (word: string) => `word:${word}`
export const lookupWord = (word: string) => word.trim().toLowerCase().slice(0, MostLetters)

const count = (value: unknown) => typeof value === 'number' && value > 0 ? value : 0

/** The most looked up first. */
export function toLookups(counters: readonly JsonRecord[], tombstones: readonly JsonRecord[]): LookedUp[] {
  const removed = new Map(tombstones.filter(({ entityType }) => entityType === 'word_lookup').map(({ syncId, deletedAt }) => [syncId, count(deletedAt)]))
  const found = new Map<string, { word: string; count: number; at: number; devices: Map<string, number> }>()
  for (const record of counters) {
    if (!isRecord(record) || typeof record.word !== 'string' || typeof record.writerOrigin !== 'string') continue
    const word = lookupWord(record.word)
    const at = count(record.lastLookedUpAt)
    if (!word || !at || !count(record.count) || at <= (removed.get(lookupGrave(word)) ?? 0)) continue
    const entry = found.get(word) ?? { word, count: 0, at: 0, devices: new Map() }
    entry.count += count(record.count)
    entry.at = Math.max(entry.at, at)
    entry.devices.set(record.writerOrigin, count(record.count))
    found.set(word, entry)
  }
  return [...found.values()].sort((a, b) => b.count - a.count || b.at - a.at)
}

type LookupChange = Extract<Change, { kind: 'lookup' }>
const stamp = (known: readonly LookedUp[], word: string, now: number) => Math.max(now, (known.find(entry => entry.word === word)?.at ?? 0) + 1)

/** Says what the count of [device] is now, not that it went up: that can be applied twice. */
export function countLookup(known: readonly LookedUp[], selected: string, device: string, now = Date.now()): LookupChange {
  const word = lookupWord(selected)
  const before = known.find(entry => entry.word === word)?.devices.get(device) ?? 0
  return { kind: 'lookup', at: stamp(known, word, now), word, device: device.slice(0, MostLetters), count: before + 1 }
}
/** Takes the word off the list on every device. */
export const removeLookup = (known: readonly LookedUp[], word: string, now = Date.now()): LookupChange =>
  ({ kind: 'lookup', at: stamp(known, word, now), word, device: '', count: 0 })

/** "The" and "he" are slips, not words somebody wanted to learn. The list of StatisticsViewModel.kt. */
const Common = new Set(('a an the and or but if of to in on at by for with from as into is are was were be been am do does did have has had will would ' +
  "can could shall should may might must not no yes so than then too very i me my you your he him his she her it its we us our they them their this that these " +
  "those there there's here what which who whom whose when where why how all any each every some one two it's i'm don't just only also now up out about like " +
  'more most such own same other').split(' '))
export const topLookups = (lookups: readonly LookedUp[], most = 8) =>
  lookups.slice(0, most * 6).filter(({ word }) => !Common.has(word.replaceAll('’', "'"))).slice(0, most)
