/** The likeliest unfamiliar words of a chapter, without a list of common ones to lean on: ChapterWords.kt. */
export const MinLetters = 8
const MostTimes = 2
/** Android stops at as many that its dictionary knows. */
const Most = 25

/** Long and rare, and not only written with a capital, as names are. [counts]: how often each word is there, as written. */
export function unusualWords(counts: Record<string, number>, known: ReadonlySet<string>, most = Most): string[] {
  const found = new Map<string, { times: number; lower: boolean }>()
  for (const [written, times] of Object.entries(counts)) {
    const word = written.toLowerCase()
    const entry = found.get(word) ?? { times: 0, lower: false }
    found.set(word, { times: entry.times + times, lower: entry.lower || written === word })
  }
  return [...found].filter(([word, { times, lower }]) => lower && times <= MostTimes && word.length >= MinLetters && /^\p{L}+$/u.test(word) && !known.has(word))
    .sort(([a, one], [b, two]) => one.times - two.times || b.length - a.length || (a < b ? -1 : 1))
    .slice(0, most).map(([word]) => word)
}
