/**
 * What a voice is given to say in place of what is written, with the rules of SpeechPronunciation.kt: the user's own
 * corrections for a book, and what voices read badly. The mark on the page stays on the words of the book.
 */
export interface Correction { original: string; spoken: string }
export interface Spoken { text: string; /** The part of the sentence that a part of [text] stands for. */ source(start: number, end: number): [start: number, end: number] }

export const MostLetters = { original: 120, spoken: 200 }
const MostCorrections = 100
const Key = 'vayana.pronunciations'

export function corrections(rules: readonly Correction[]): Correction[] {
  const found = new Map<string, Correction>()
  for (const rule of rules) {
    const [original, spoken] = [String(rule?.original ?? '').trim(), String(rule?.spoken ?? '').trim()]
    const key = original.toLowerCase()
    if (original && spoken && original.length <= MostLetters.original && spoken.length <= MostLetters.spoken && !found.has(key)) found.set(key, { original, spoken })
  }
  return [...found.values()].slice(0, MostCorrections)
}
function all(): Record<string, Correction[]> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(Key)!)
    return typeof saved === 'object' && saved ? saved as Record<string, Correction[]> : {}
  } catch {
    return {}
  }
}
export function savedCorrections(book: string): Correction[] {
  const own = all()[book]
  return Array.isArray(own) ? corrections(own) : []
}
export function saveCorrections(book: string, rules: readonly Correction[]): void {
  const { [book]: _, ...others } = all()
  localStorage.setItem(Key, JSON.stringify(rules.length ? { ...others, [book]: corrections(rules) } : others))
}

const Elisions: Record<string, string> = {
  em: 'them', im: 'him', er: 'her', bout: 'about', cause: 'because', cos: 'because', coz: 'because', cuz: 'because', til: 'until', till: 'until',
  tis: 'it is', twas: 'it was', twere: 'it were', twill: 'it will', twould: 'it would', tween: 'between', neath: 'beneath', gainst: 'against',
  fore: 'before', cept: 'except', round: 'around', scuse: 'excuse',
}
const DroppedG = 'go do com gett giv tak mak look talk walk runn read writ think wait try work liv feel hav say be keep tell putt sitt stand start stopp laugh cry ask listen watch hurt lov hop wish pray hold bring someth noth anyth everyth'
  .split(' ').map(stem => `${stem}in`).join('|')
/** Drawn-out sounds, which voices spell. Not in capitals: those can be initials. */
const Sounds: [pattern: string, spoken: string][] = [
  ['h+m{2,}', 'hmm'], ['m{3,}', 'mmm'], ['u+h{2,}', 'uh'], ['a+h{2,}', 'ah'], ['o+h{2,}', 'oh'], ['s+h{2,}', 'shh'], ['e+h+', 'ay'], ['aye', 'eye'], ['huh+', 'huh'],
  ['u+m+', 'um'], ['e+r+m+', 'erm'], ['u+g+h+', 'ugh'], ['p+h+e+w+', 'phew'], ['p+s+s+t+', 'psst'], ['t+s+k+', 'tut'], ['o+w+w+', 'ow'], ['o+o+p+s+', 'oops'], ['y+i+k+e+s+', 'yikes'],
]
const start = '(?<![\\p{L}\\p{N}_])'
const end = '(?![\\p{L}\\p{N}_])'
const RomanValues: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 }

/** Only in clear labels: "I" is a word, and "MIX" too. */
function roman(match: RegExpExecArray, text: string): string | null {
  const [written] = match
  const letters = written.normalize('NFKC').toUpperCase()
  if (!/^(?=.)M{0,3}(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/.test(letters)) return null
  const labelled = /\b(chapter|ch\.?|part|book|volume|vol\.?|section|sec\.?|act|scene|appendix|figure|fig\.?|table|episode)\s+$/i.test(text.slice(0, match.index))
  const alone = text.trim().replace(/[.:)]+$/, '') === written && written.length > 1 && written === written.toUpperCase()
  if (!labelled && !alone && !/[\u2160-\u217f]/.test(written)) return null
  return String([...letters].reduce((sum, letter, at) => sum + RomanValues[letter]! * (RomanValues[letter]! < (RomanValues[letters[at + 1]!] ?? 0) ? -1 : 1), 0))
}

/** For books in English. The first that wants a part of the sentence gets it. */
const English: [RegExp, (match: RegExpExecArray, text: string) => string | null][] = [
  [new RegExp(`${start}(?:[IVXLCDMivxlcdm]+|[\\u2160-\\u217f]+)${end}`, 'gu'), roman],
  [new RegExp(`${start}(?:${Sounds.map(([pattern]) => pattern).join('|')})${end}`, 'giu'), ([word]) => {
    const sound = word === word.toUpperCase() ? undefined : Sounds.find(([pattern]) => new RegExp(`^${pattern}$`, 'i').test(word))?.[1]
    return sound === word ? null : sound ?? null
  }],
  [new RegExp(`${start}['’‘ʼ](${Object.keys(Elisions).join('|')})${end}`, 'giu'), match => Elisions[match[1]!.toLowerCase()]!],
  [new RegExp(`${start}['’‘ʼ]n['’‘ʼ]${end}`, 'giu'), () => 'and'],
  [new RegExp(`${start}(${DroppedG})['’‘ʼ]${end}`, 'giu'), match => `${match[1]!.toLowerCase()}g`],
  // Two words with a dash between them would be said as one.
  [/(?<=[\p{L}.,!?'’"”])—(?=[\p{L}'‘"“])/gu, () => ', '],
  // SHOUTED words are spelled out by some voices. Real initials stay as they are.
  [/(?<![\p{L}\p{N}_'’])\p{Lu}{4,}(?![\p{L}\p{N}_'’])/gu, ([word]) =>
    /[AEIOUY]/.test(word) && /[^IVXLCDM]/.test(word) && !/[^AEIOUY]{3,}/.test(word) ? word.toLowerCase() : null],
]

const literally = (words: string) => words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** "M. Dupont", in a book that its tags call French. */
const Monsieur: typeof English[number] = [/(?<![\p{L}\p{N}_])M\.(?=\s+\p{Lu}\p{L})/gu, () => 'Monsieur']
export const isFrench = (tags: readonly string[]) => tags.some(tag => /^(france|french)$/i.test(tag))

/** Made once for a book. */
export function pronouncer(rules: readonly Correction[], isEnglish: boolean, french = false): (text: string) => Spoken {
  const own = corrections(rules).sort((a, b) => b.original.length - a.original.length)
  const wanted = new Map(own.map(({ original, spoken }) => [original.toLowerCase(), spoken]))
  const english = french ? [...English.slice(0, 1), Monsieur, ...English.slice(1)] : English
  const kinds: typeof English = [
    ...own.length ? [[new RegExp(`${start}(?:${own.map(({ original }) => literally(original)).join('|')})${end}`, 'giu'),
      ([word]: RegExpExecArray) => wanted.get(word.toLowerCase()) ?? null] as typeof English[number]] : [],
    ...isEnglish ? english : [],
  ]
  return text => {
    const changes: { from: number; to: number; spoken: string }[] = []
    for (const [pattern, say] of kinds) {
      for (const match of text.matchAll(pattern)) {
        const [from, to] = [match.index, match.index + match[0].length]
        if (changes.some(other => from < other.to && to > other.from)) continue
        const spoken = say(match, text)
        if (spoken !== null) changes.push({ from, to, spoken })
      }
    }
    changes.sort((a, b) => a.from - b.from)
    let said = ''
    let at = 0
    const parts: { at: number; end: number; from: number; to: number }[] = []
    for (const { from, to, spoken } of changes) {
      said += text.slice(at, from)
      parts.push({ at: said.length, end: said.length + spoken.length, from, to })
      said += spoken
      at = to
    }
    said += text.slice(at)
    /** Where the letter at [index] comes from. Anything inside a replacement stands for all of what it replaces. */
    const back = (index: number, isEnd: boolean) => {
      let shift = 0
      for (const part of parts) {
        if (index < part.at || (isEnd && index === part.at)) break
        if (isEnd ? index <= part.end : index < part.end) return isEnd ? part.to : part.from
        shift = part.to - part.end
      }
      return index + shift
    }
    return { text: said, source: (start, end) => [back(start, false), back(end, true)] }
  }
}
