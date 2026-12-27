import assert from 'node:assert/strict'
import test from 'node:test'
import { ReadingTime } from '../../src/reader/time.ts'

const Minute = 60_000
const Start = 1_800_000_000_000

/** The rules of ReadingIntervals.decode and ReadingSessionRepositoryImpl.mergeCloudSession, and T.merge on the Kindle. */
function accepted(session: any): void {
  const { startedAt, endedAt, durationSeconds, activeIntervals } = session
  assert.ok(activeIntervals.length <= 60_000)
  const spans: number[][] = activeIntervals.split(',').map((part: string) => part.split(':').map(Number))
  assert.ok(spans.length <= 1000)
  spans.forEach(([start, end], index) => {
    assert.ok(Number.isSafeInteger(start) && start! > 0 && end! > start! && start! >= startedAt && end! <= endedAt)
    if (index) assert.ok(spans[index - 1]![1]! <= start!)
  })
  const total = spans.reduce((sum, [start, end]) => sum + end! - start!, 0)
  assert.equal(Math.max(Math.floor(total / 1000), 1), durationSeconds)
  assert.ok(durationSeconds > 0 && durationSeconds <= Math.floor((endedAt - startedAt) / 1000))
}
/** Looks at the time every 15 seconds, as the reader does. */
function pass(time: ReadingTime, from: number, minutes: number, present = true): number {
  for (let at = from; at < from + minutes * Minute; at += 15_000) time.update(at, present)
  time.update(from + minutes * Minute, present)
  return from + minutes * Minute
}

test('counts the minutes between page turns', () => {
  const time = new ReadingTime(Start)
  let now = Start
  for (let turn = 0; turn < 10; turn++) {
    now = pass(time, now, 2)
    time.active(now)
  }
  const session = time.session()!
  accepted(session)
  assert.equal(session.durationSeconds, 1200)
  assert.equal(session.activeIntervals, `${Start}:${now}`)
})

test('the first page counts, however soon it is turned', () => {
  const time = new ReadingTime(Start)
  time.active(Start + 9000)
  assert.equal(time.session()!.durationSeconds, 9)
})

test('a book that was only opened was not read', () => {
  const time = new ReadingTime(Start)
  pass(time, Start, 3)
  assert.equal(time.session(), null)
})

test('a tab left open overnight counts five minutes more, not the night', () => {
  const time = new ReadingTime(Start)
  let now = pass(time, Start, 4)
  time.active(now)
  const first = time.session()!.syncId
  now = pass(time, now, 8 * 60)
  assert.equal(time.session()!.durationSeconds, 9 * 60)
  accepted(time.session())
  time.active(now)
  time.active(pass(time, now, 1))
  assert.notEqual(time.session()!.syncId, first)
  assert.equal(time.session()!.durationSeconds, 60)
  accepted(time.session())
})

test('a computer that slept counts up to when it was last awake', () => {
  const time = new ReadingTime(Start)
  let now = pass(time, Start, 2)
  time.active(now)
  now += 10 * Minute // nothing ran in between
  time.active(now)
  time.active(pass(time, now, 1))
  accepted(time.session())
  assert.equal(time.session()!.durationSeconds, 3 * 60)
})

test('another window in front stops the time, and coming back goes on with it', () => {
  const time = new ReadingTime(Start)
  let now = pass(time, Start, 2)
  time.active(now)
  const { syncId } = time.session()!
  now = pass(time, now, 3, false)
  time.active(pass(time, now, 1))
  accepted(time.session())
  assert.deepEqual([time.session()!.syncId, time.session()!.durationSeconds], [syncId, 3 * 60])
})

test('any mix of turns, sleep, clock changes and other windows gives sessions that Android accepts', () => {
  let seed = 7
  const random = () => (seed = seed * 48271 % 2147483647) / 2147483647
  for (let run = 0; run < 300; run++) {
    let now = Start
    const time = new ReadingTime(now)
    const sizes = new Map<unknown, number>()
    for (let step = 0; step < 200; step++) {
      const kind = random()
      now += kind < 0.05 ? -random() * 3_600_000 : kind < 0.1 ? random() * 36_000_000 : random() * 30_000
      now = Math.round(now)
      if (random() < 0.4) time.active(now)
      else time.update(now, random() < 0.8)
      const session = time.session()
      if (!session) continue
      accepted(session)
      assert.ok(session.durationSeconds as number >= (sizes.get(session.syncId) ?? 0)) // it only ever grows
      sizes.set(session.syncId, session.durationSeconds as number)
    }
  }
})

test('tells the time that was listened from the time that was read', () => {
  const time = new ReadingTime(Start)
  let now = pass(time, Start, 2)
  time.active(now)
  time.listen(now, true)
  for (let sentence = 0; sentence < 18; sentence++) {
    now += 10_000
    time.active(now)
    time.update(now, true)
  }
  time.listen(now, false)
  now = pass(time, now, 1)
  const session = time.session()!
  accepted(session)
  assert.deepEqual([session.durationSeconds, session.listenedSeconds], [360, 180])
  const silent = new ReadingTime(Start)
  silent.active(pass(silent, Start, 2))
  assert.ok(!('listenedSeconds' in silent.session()!))
})
