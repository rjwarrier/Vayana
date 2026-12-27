/**
 * How long a book was read (DESIGN.md 7.6). Only looks at the times it is given, so that it can be tested without
 * waiting. What it returns follows the rules of ReadingIntervals.kt and mergeCloudSession: Android refuses all else.
 */
import type { JsonRecord } from '../sync/snapshot.ts'

/** A page may take this long to read. After that nobody is reading any more. */
const Idle = 5 * 60_000
/** [update] is called far more often than this. When it was not, the computer was asleep. */
const Asleep = 60_000
const LongBreak = 30 * 60_000
/** Android accepts 1,000. */
const MaxIntervals = 900

export class ReadingTime {
  private id = ''
  private intervals: [start: number, end: number][] = []
  private running = false
  private turned = false
  /** Whether the book is being read aloud, and for how long it was. Android tells the two apart. */
  private aloud = false
  private listened = 0
  private activity: number
  private seen: number

  /** Starts at once: the first page is read too. */
  constructor(now: number) {
    this.activity = this.seen = now
    this.begin()
    this.update(now, true)
  }

  /** The reader did something, such as turning a page. */
  active(now: number): void {
    this.update(now, true)
    this.activity = now
    this.turned = true
    this.update(now, true)
  }

  listen(now: number, aloud: boolean): void {
    this.active(now)
    this.aloud = aloud
  }

  /** [present] is whether the book is on the screen and in front. */
  update(now: number, present: boolean): void {
    if (now < this.seen) {
      // The clock was set back. A session cannot go back in time, so this one ends here.
      this.begin()
      this.activity = now
    } else if (this.running) {
      const last = this.intervals.at(-1)!
      const end = Math.min(now - this.seen > Asleep ? this.seen : now, this.activity + Idle)
      if (this.aloud) this.listened += Math.max(end - last[1], 0)
      last[1] = Math.max(last[1], end)
      if (!present || end < now) this.running = false
    }
    this.seen = now
    if (!present || this.running || now >= this.activity + Idle) return
    if (now - (this.intervals.at(-1)?.[1] ?? now) > LongBreak || this.intervals.length >= MaxIntervals) this.begin()
    this.running = true
    this.intervals.push([now, now])
  }

  /** The session so far. Null while no page was turned: a book that is only opened is not read. */
  session(): JsonRecord | null {
    const spans = this.intervals.filter(([start, end]) => end > start)
    const milliseconds = spans.reduce((sum, [start, end]) => sum + end - start, 0)
    if (!this.turned || milliseconds < 1000) return null
    const listened = Math.floor(this.listened / 1000)
    return {
      syncId: this.id, startedAt: spans[0]![0], endedAt: spans.at(-1)![1], durationSeconds: Math.floor(milliseconds / 1000),
      activeIntervals: spans.map(span => span.join(':')).join(','), ...listened > 0 && { listenedSeconds: listened },
    }
  }

  private begin(): void {
    this.id = `session-${crypto.randomUUID()}`
    this.intervals = []
    this.listened = 0
    this.running = this.turned = false
  }
}
