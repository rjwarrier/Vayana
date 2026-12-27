import assert from 'node:assert/strict'
import test from 'node:test'
import { countLookup, removeLookup, toLookups, topLookups } from '../../src/library/lookups.ts'
import { applyChanges, Draft, type Change } from '../../src/sync/draft.ts'
import type { JsonRecord, Manifest } from '../../src/sync/snapshot.ts'

const Now = 1_000_000_000
function apply(counters: JsonRecord[], changes: Change[], tombstones: JsonRecord[] = []) {
  const draft = new Draft({ document: {}, paths: new Map() } as unknown as Manifest, new Map<string, JsonRecord>([
    ['wordLookupCounters', { wordLookupCounters: counters }], ['tombstones', { tombstones }],
  ]), Now)
  applyChanges(draft, changes)
  return { counters: [...draft.list('wordLookupCounters')], tombstones: [...draft.list('tombstones')] }
}
const counter = (word: string, writerOrigin: string, count: number, lastLookedUpAt = 10): JsonRecord => ({ word, writerOrigin, count, lastLookedUpAt })

test('counts of all devices are added up, the most looked up first', () => {
  const found = toLookups([counter('quiet', 'Phone', 2), counter('those', 'Phone', 9), counter('quiet', 'Kindle', 3, 20), counter('bad', 'Phone', 0), counter('gone', 'Phone', 4)],
    [{ syncId: 'word:gone', entityType: 'word_lookup', deletedAt: 10 }])
  assert.deepEqual(found.map(({ word, count, at }) => [word, count, at]), [['those', 9, 10], ['quiet', 5, 20]])
  assert.deepEqual(topLookups(found).map(({ word }) => word), ['quiet'])
})

test('a look-up adds one to this device only, and can be applied twice', () => {
  const before = [counter('quiet', 'Phone', 2), counter('quiet', 'Web', 1)]
  const change = countLookup(toLookups(before, []), ' Quiet ', 'Web', Now)
  assert.deepEqual(apply(before, [change, change]).counters, [counter('quiet', 'Phone', 2), counter('quiet', 'Web', 2, Now)])
  assert.deepEqual(apply([], [countLookup([], 'New', 'Web', Now)]).counters, [counter('new', 'Web', 1, Now)])
  // Counted further elsewhere in the meantime.
  assert.equal(apply([counter('quiet', 'Web', 7)], [change]).counters[0]!.count, 7)
})

// The cases of WordLookupRemovalTest.kt.
test('a removed word is gone from every device, stays gone, and can be looked up again', () => {
  const before = [counter('those', 'Phone', 2), counter('creativity', 'Phone', 1), counter('those', 'Kindle', 1)]
  const removal = removeLookup(toLookups(before, []), 'those', Now)
  const after = apply(before, [removal])
  assert.deepEqual(after.counters, [counter('creativity', 'Phone', 1)])
  assert.deepEqual(after.tombstones, [{ syncId: 'word:those', entityType: 'word_lookup', deletedAt: Now }])
  assert.equal(apply([], [{ ...countLookup([], 'those', 'Web', Now), at: Now }], after.tombstones).counters.length, 0)
  assert.equal(apply([], [countLookup([], 'those', 'Web', Now + 1)], after.tombstones).counters.length, 1)
  // Looked up again elsewhere after it was removed here.
  assert.equal(apply([counter('those', 'Phone', 3, Now + 5)], [removal]).counters.length, 1)
})
