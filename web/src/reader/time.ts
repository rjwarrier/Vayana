/**
 * How long a book was read (DESIGN.md 7.6), by the rules of the Kindle companion (readingtime.lua): only page turns
 * count, so a book that is opened and left adds nothing. Only looks at the times it is given, so that it can be tested
 * without waiting. What it returns follows ReadingIntervals.kt and mergeCloudSession: Android refuses all else.
 */
import type { JsonRecord } from '../sync/snapshot.ts'

/** After a longer gap between two turns nobody was reading all the while: it counts as one typical page. */
const Idle = 120_000
/** Sooner after opening, the page is only settling. */
const MinTurn = 2_000
/** A typical page, until there are page times to tell. */
const PageTime = 30_000
const History = 8
/** The Kindle starts a new session after every pause. A browser window loses the focus too often for that. */
const LongBreak = 30 * 60_000
/** Android accepts 1,000. */
const MaxIntervals = 900

export class ReadingTime {
  private id = ''
  private intervals: [start: number, end: number][] = []
  /** The last page times, for the typical one. */
  private gaps: number[] = []
  private turns = 0
  private paused = false
  /** Whether the book is being read aloud, and for how long it was. Android tells the two apart. */
  private aloud = false
  private listened = 0
  /** Up to when the time is accounted for. */
  private anchor: number
  private seen: number

  constructor(now: number) {
    this.anchor = this.seen = now
    this.begin()
  }

  turn(now: number): void {
    if (this.wentBack(now)) return
    if (this.paused) return this.resume(now)
    if (this.aloud) return this.spoken(now)
    const gap = now - this.anchor
    if (gap < MinTurn && !this.turns) return
    this.credit(gap <= Idle ? gap : this.typical())
    if (gap >= MinTurn) {
      this.turns++
      if (gap <= Idle) this.gaps = [...this.gaps, gap].slice(-History)
    }
    this.anchor = now
    if (gap > LongBreak) this.startOver()
    else if (this.intervals.length >= MaxIntervals) this.begin()
  }

  /** Reading stops: the book is closed, or something else is in front. The page being read counts as one typical page at most. */
  pause(now: number): void {
    if (this.wentBack(now) || this.paused) return
    if (this.aloud) this.spoken(now)
    else if (this.turns) this.credit(Math.min(now - this.anchor, this.typical()))
    this.anchor = now
    this.paused = true
  }

  /** The book is in front again. That is no reading yet: the next turn is. */
  resume(now: number): void {
    if (this.wentBack(now) || !this.paused) return
    this.paused = false
    this.anchor = now
    this.turns = 0
    this.gaps = []
    if (now - (this.intervals.at(-1)?.[1] ?? now) > LongBreak) this.startOver()
  }

  /** The Kindle does not read aloud. Here all of that time counts, as no pages need to be turned. */
  listen(now: number, aloud: boolean): void {
    if (aloud === this.aloud || this.wentBack(now)) return
    if (aloud) {
      this.pause(now)
      this.resume(now)
    } else {
      if (!this.paused) this.spoken(now)
      this.turns ||= 1
    }
    this.aloud = aloud
  }

  /** A sentence was read aloud. */
  spoken(now: number): void {
    if (this.wentBack(now) || !this.aloud || this.paused) return
    const gap = now - this.anchor
    this.listened += this.credit(gap <= Idle ? gap : this.typical())
    this.anchor = now
  }

  /** The session so far, or null while there is none. */
  session(): JsonRecord | null {
    const milliseconds = this.intervals.reduce((sum, [start, end]) => sum + end - start, 0)
    if (milliseconds < 1000) return null
    const listened = Math.floor(this.listened / 1000)
    return {
      syncId: this.id, startedAt: this.intervals[0]![0], endedAt: this.intervals.at(-1)![1], durationSeconds: Math.floor(milliseconds / 1000),
      activeIntervals: this.intervals.map(span => span.join(':')).join(','), ...listened > 0 && { listenedSeconds: listened },
    }
  }

  private typical(): number {
    return this.gaps.toSorted((a, b) => a - b)[Math.ceil(this.gaps.length / 2) - 1] ?? PageTime
  }

  private credit(milliseconds: number): number {
    if (milliseconds <= 0) return 0
    const last = this.intervals.at(-1)
    if (last?.[1] === this.anchor) last[1] += milliseconds
    else this.intervals.push([this.anchor, this.anchor + milliseconds])
    return milliseconds
  }

  /** Whether the clock was set back. A session cannot go back in time, so this one ends here. */
  private wentBack(now: number): boolean {
    const back = now < this.seen
    this.seen = now
    if (back) {
      this.startOver()
      this.anchor = now
    }
    return back
  }

  private startOver(): void {
    this.begin()
    this.turns = 0
    this.gaps = []
  }

  private begin(): void {
    this.id = `session-${crypto.randomUUID()}`
    this.intervals = []
    this.listened = 0
  }
}
