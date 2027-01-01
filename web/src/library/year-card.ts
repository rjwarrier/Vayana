/** Where the books go in the pictures of a year, as in LibraryStatsShareModel.kt. */

/** At most [most] of [items], taken evenly from first to last. */
export const sampleEvenly = <T>(items: readonly T[], most: number): T[] =>
  items.length <= most ? [...items] : Array.from({ length: most }, (_, index) => items[Math.floor(index * items.length / most)]!)

/** The largest 2:3 covers with which [count] of them fit. The last row may be shorter. */
export function wallGrid(count: number, width: number, height: number, gap: number): { columns: number; width: number; height: number } {
  let best = { columns: 1, width: 0, height: 0 }
  for (let columns = 1; columns <= Math.min(5, count); columns++) {
    const rows = Math.ceil(count / columns)
    const cell = Math.min((width - gap * (columns - 1)) / columns, (height - gap * (rows - 1)) / rows / 1.5, 440)
    if (cell > best.width) best = { columns, width: cell, height: cell * 1.5 }
  }
  return best
}

/** How many covers go in each row so that they fill a square. The longer rows are in the middle, behind the words. */
export function mosaicRows(count: number): number[] {
  let best: number[] = []
  let least = Infinity
  for (let rows = 1; rows <= Math.min(4, count); rows++) {
    const sizes = Array<number>(rows).fill(Math.floor(count / rows))
    const fromMiddle = sizes.map((_, row) => row).sort((a, b) => Math.abs(a - (rows - 1) / 2) - Math.abs(b - (rows - 1) / 2))
    for (const row of fromMiddle.slice(0, count % rows)) sizes[row]!++
    const off = Math.max(...sizes.map(size => Math.abs(Math.log(rows / size / 0.8))))
    if (off < least) [best, least] = [sizes, off]
  }
  return best
}
