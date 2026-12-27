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
/** Seconds since the start, turned at each of [at]. */
function read(...at: number[]): ReadingTime {
  const time = new ReadingTime(Start)
  for (const seconds of at) time.turn(Start + seconds * 1000)
  return time
}
const seconds = (time: ReadingTime) => time.session()?.durationSeconds ?? 0

// The cases of kindle/tests/readingtime_test.lua, so that both count the same.
test('counts the time between page turns, the first page too', () => {
  const time = read(60, 180)
  accepted(time.session())
  assert.equal(seconds(time), 180)
  assert.equal(time.session()!.activeIntervals, `${Start}:${Start + 180_000}`)
})

test('a book that was opened and left counts nothing', () => {
  const time = new ReadingTime(Start)
  time.pause(Start + 4_000_000)
  assert.equal(time.session(), null)
  const settled = read(1)
  settled.pause(Start + 900_000)
  assert.equal(settled.session(), null)
})

test('a gap of more than two minutes counts as one typical page', () => {
  assert.equal(seconds(read(40, 80, 1700)), 120)
  const time = read(500, 530) // 30 seconds before there are page times
  assert.equal(time.session()!.activeIntervals, `${Start}:${Start + 30_000},${Start + 500_000}:${Start + 530_000}`)
  accepted(time.session())
})

test('closing adds what was read of the last page, one typical page at most, and only once', () => {
  const long = read(20, 40, 60, 90)
  long.pause(Start + 1_500_000)
  long.pause(Start + 1_600_000)
  assert.equal(seconds(long), 110)
  const short = read(60)
  short.pause(Start + 70_000)
  assert.equal(seconds(short), 70)
})

test('time in another window does not count, and coming back goes on with the session at the next turn', () => {
  const time = read(60)
  const { syncId } = time.session()!
  time.pause(Start + 70_000)
  time.resume(Start + 500_000)
  assert.equal(seconds(time), 70)
  time.pause(Start + 520_000) // nothing was turned in between
  time.resume(Start + 600_000)
  time.turn(Start + 625_000)
  accepted(time.session())
  assert.deepEqual([time.session()!.syncId, seconds(time)], [syncId, 95])
})

test('after a long break a new session begins', () => {
  const time = read(60)
  const { syncId } = time.session()!
  time.turn(Start + 8 * 60 * Minute)
  assert.equal(time.session(), null)
  time.turn(Start + 8 * 60 * Minute + 20_000)
  assert.notEqual(time.session()!.syncId, syncId)
  assert.equal(seconds(time), 20)
})

test('any mix of turns, breaks, voices and clock changes gives sessions that Android accepts', () => {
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
      const what = random()
      if (what < 0.5) time.turn(now)
      else if (what < 0.6) time.pause(now)
      else if (what < 0.75) time.resume(now)
      else if (what < 0.85) time.listen(now, random() < 0.5)
      else time.spoken(now)
      const session = time.session()
      if (!session) continue
      accepted(session)
      assert.ok((session.listenedSeconds as number ?? 0) <= (session.durationSeconds as number))
      assert.ok(session.durationSeconds as number >= (sizes.get(session.syncId) ?? 0)) // it only ever grows
      sizes.set(session.syncId, session.durationSeconds as number)
    }
  }
})

test('tells the time that was listened from the time that was read', () => {
  const time = read(60, 120)
  let now = Start + 120_000
  time.listen(now, true)
  for (let sentence = 0; sentence < 18; sentence++) time.spoken(now += 10_000)
  time.listen(now, false)
  time.turn(now += 60_000)
  accepted(time.session())
  assert.deepEqual([seconds(time), time.session()!.listenedSeconds], [360, 180])
  assert.ok(!('listenedSeconds' in read(60).session()!))
})
