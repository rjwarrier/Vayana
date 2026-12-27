/** How long this reader really takes, against the engine's fixed estimate: the rules of ReadingPace.kt. */
export interface Pace { actual: number; estimated: number }
const Key = 'vayana.pace'
/** Seconds that must be measured before they say more than the estimate. */
const MinEstimated = 600
/** Older reading counts for less. */
const Keep = 0.9995

export function savedPace(): Pace {
  try {
    const { actual, estimated } = JSON.parse(localStorage.getItem(Key)!)
    if (actual >= 0 && estimated >= 0) return { actual, estimated }
  } catch {
    // Nothing measured yet.
  }
  return { actual: 0, estimated: 0 }
}
export const savePace = (pace: Pace) => localStorage.setItem(Key, JSON.stringify(pace))

export const paceFactor = ({ actual, estimated }: Pace) =>
  estimated < MinEstimated || actual <= 0 ? 1 : Math.min(Math.max(actual / estimated, 0.4), 2.5)
export const addPace = (all: Pace, one: Pace): Pace => ({ actual: all.actual * Keep + one.actual, estimated: all.estimated * Keep + one.estimated })

/** Makes samples of the book's "time left". A jump, a long gap and a flip faster than anyone reads give none. */
export class PaceTracker {
  private last: { left: number; at: number } | null = null

  /** The reader was away. */
  reset(): void {
    this.last = null
  }

  turned(minutesLeft: number | null, now: number): Pace | null {
    const { last } = this
    this.last = minutesLeft === null ? null : { left: minutesLeft, at: now }
    if (minutesLeft === null || !last) return null
    const estimated = (last.left - minutesLeft) * 60
    const actual = (now - last.at) / 1000
    return estimated >= 1 && estimated <= 180 && actual >= 2 && actual <= 300 && actual >= estimated / 5 ? { actual, estimated } : null
  }
}
