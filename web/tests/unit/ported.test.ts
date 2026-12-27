/** Rules taken over from the Android app, with the cases of its own tests where it has them. */
import assert from 'node:assert/strict'
import test from 'node:test'
import { inSeries, seriesKey, toBook, withSeries, type Book, type LibraryView, type Note } from '../../src/library/books.ts'
import { unusualWords } from '../../src/library/chapter.ts'
import { importClippings, parseClippings } from '../../src/library/clippings.ts'
import { finishDates, finishPlan, readingPresets, smartShelves } from '../../src/library/plans.ts'
import { findBooks, findNotes, findPassages, queryParts } from '../../src/library/search.ts'
import { elapsed, pauseTimer, printedPace, resumeTimer, startTimer, stopTimer } from '../../src/library/timer.ts'
import { addPace, paceFactor, PaceTracker } from '../../src/reader/pace.ts'
import { pronouncer, type Correction } from '../../src/reader/pronounce.ts'
import { readerSettings } from '../../src/reader/style.ts'

const book = (changes: Record<string, unknown> = {}): Book => toBook({ syncId: 'b', title: 'Book', format: 'EPUB', createdAt: 1, ...changes })
const note = (changes: Partial<Note>): Note => ({
  id: 'n', bookId: 'b', type: 'HIGHLIGHT', color: 'yellow', locator: 'x', chapter: '', chapterHref: '', text: '', note: '', question: '', createdAt: 1, updatedAt: 1, popular: false, ...changes,
})

const say = (text: string, rules: Correction[] = []) => pronouncer(rules, true)(text)

test('voices get dialogue, sounds and shouting as they are spoken', () => {
  const same = (text: string) => assert.equal(say(text).text, text)
  assert.equal(say('Eh? Aye! Huhhh, ummm, ermm, ughhh, pheww, pssst, tsk, owww, ooops, yikes!').text, 'ay? eye! huh, um, erm, ugh, phew, psst, tut, ow, oops, yikes!')
  same('They buy layer cakes, ehrenberg, EH AYE and 10 mm.')
  same('5 mm, HMMM, MMM, Muhammad and summmer.')
  assert.equal(say('Rock ’n’ roll. Wait \'til morning.').text, 'Rock and roll. Wait until morning.')
  assert.equal(say('THE END, said NASA to the FBI and USSR in 1990.').text, 'THE END, said nasa to the FBI and USSR in 1990.')
  assert.equal(say('He stopped—then ran. 1990–95 and a — b stay.').text, 'He stopped, then ran. 1990–95 and a — b stay.')
  assert.equal(pronouncer([], true, true)('M. Dupont met M. Émile, AM. Dupont and M. 12').text, 'Monsieur Dupont met Monsieur Émile, AM. Dupont and M. 12')
  assert.equal(pronouncer([], false)('Aye ’em').text, 'Aye ’em')
})

test('Roman numbers are read as numbers only where they are numbers', () => {
  const source = 'CHAPTER I. Part IV, Volume XII, Section ix, Scene XL and Book MCMXCIX.'
  const spoken = say(source)
  assert.equal(spoken.text, 'chapter 1. Part 4, Volume 12, Section 9, Scene 40 and Book 1999.')
  const at = spoken.text.indexOf('1999')
  assert.deepEqual(spoken.source(at, at + 4), [source.indexOf('MCMXCIX'), source.indexOf('MCMXCIX') + 7])
  assert.deepEqual(['XIV.', 'Ⅻ', 'Chapter mMm'].map(text => say(text).text), ['14.', '12', 'Chapter 3000'])
  const prose = 'I mix civic words with IV treatment, M. Smith, Chapter IIII and Part IC.'
  assert.equal(say(prose).text, prose)
})

test('the mark stays on the words of the book, whatever is said for them', () => {
  const source = '😀 Tell ’em ’tis somethin’ wonderful.'
  const spoken = say(source)
  assert.equal(spoken.text, '😀 Tell them it is something wonderful.')
  assert.deepEqual(spoken.source(0, 2), [0, 2])
  for (const [said, written] of [['them', '’em'], ['it is', '’tis'], ['something', 'somethin’'], ['wonderful', 'wonderful']] as const) {
    const at: number = spoken.text.indexOf(said)
    const from: number = source.indexOf(written)
    assert.deepEqual(spoken.source(at, at + said.length), [from, from + written.length], said)
  }
  const middle = spoken.text.indexOf('them') + 1
  assert.deepEqual(spoken.source(middle, middle + 1), [source.indexOf('’em'), source.indexOf('’em') + 3])
})

test('the user\'s own pronunciations come first, the longest before others', () => {
  const name = say('Hermione met Hermiones and HERMIONE today.', [{ original: 'Hermione', spoken: 'her MY oh nee' }])
  assert.equal(name.text, 'her MY oh nee met Hermiones and her MY oh nee today.')
  assert.deepEqual(name.source(0, 12), [0, 8])
  assert.equal(say('New York and York', [{ original: 'York', spoken: 'yorkshire' }, { original: 'New York', spoken: 'York' }]).text, 'York and yorkshire')
  assert.equal(say('hmmm and mmm', [{ original: 'mmm', spoken: 'my sound' }]).text, 'hmm and my sound')
  assert.equal(say('aye, eh', [{ original: 'aye', spoken: 'yes' }, { original: 'eh', spoken: 'eh' }]).text, 'yes, eh')
  assert.equal(say('What? (sic)', [{ original: '(sic)', spoken: '.*' }]).text, 'What? .*')
})

test('the time left follows how fast the reader is, once enough was measured', () => {
  assert.equal(paceFactor({ actual: 900, estimated: 599 }), 1)
  assert.equal(paceFactor({ actual: 900, estimated: 600 }), 1.5)
  assert.equal(paceFactor({ actual: 9000, estimated: 600 }), 2.5)
  assert.equal(paceFactor({ actual: 60, estimated: 600 }), 0.4)
  assert.ok(addPace({ actual: 1000, estimated: 1000 }, { actual: 1, estimated: 1 }).actual < 1001)
  const tracker = new PaceTracker()
  assert.equal(tracker.turned(100, 0), null)
  assert.deepEqual(tracker.turned(99, 90_000), { actual: 90, estimated: 60 })
  assert.equal(tracker.turned(98, 91_000), null, 'a flip')
  assert.equal(tracker.turned(90, 180_000), null, 'a jump')
  assert.equal(tracker.turned(89, 600_000), null, 'a long gap')
  tracker.reset()
  assert.equal(tracker.turned(88, 660_000), null, 'the first after a break')
})

test('unusual words are long, rare, no names and not known yet', () => {
  assert.deepEqual(unusualWords({
    perspicacious: 1, Perspicacious: 1, Constantinople: 1, ephemeral: 1, luminous: 1, ordinary: 3, short: 1, 'well-known': 1, sesquipedalian: 1, forgotten: 1,
  }, new Set(['forgotten'])), ['sesquipedalian', 'ephemeral', 'luminous', 'perspicacious'])
})

const clippings = `\uFEFFThe River (Gutenberg Edition) (R. K. Narayan)
- Your Highlight on page 5 | Location 100-102 | Added on Monday, 1 January 2024 10:00:00

The first passage
==========
The River (Gutenberg Edition) (R. K. Narayan)
- Your Highlight on page 5 | Location 100-04 | Added on Monday, 1 January 2024 10:01:00

The first passage, made longer
==========
The River (Gutenberg Edition) (R. K. Narayan)
- Your Note on page 5 | Location 104 | Added on Monday, 1 January 2024 10:02:00

Think of this
==========
The River (Gutenberg Edition) (R. K. Narayan)
- Ihre Notiz auf Seite 9 | Position 900 | Hinzugefügt am Montag

A loose one
==========
The River (Gutenberg Edition) (R. K. Narayan)
- Your Bookmark on page 7 | Location 140 | Added on Monday


==========
Elsewhere (Someone)
- Your Highlight on Location 7 | Added on Monday

Another book
==========
`.replaceAll('\n', '\r\n')

test('Kindle clippings: a passage made longer counts once and a note goes with its passage', () => {
  assert.deepEqual(parseClippings(clippings), [
    { title: 'The River (Gutenberg Edition)', author: 'R. K. Narayan', highlights: [{ text: 'The first passage, made longer', note: 'Think of this' }], looseNotes: ['A loose one'] },
    { title: 'Elsewhere', author: 'Someone', highlights: [{ text: 'Another book', note: '' }], looseNotes: [] },
  ])
  assert.deepEqual(parseClippings('nothing of the kind'), [])
})

test('importing clippings twice adds nothing', () => {
  const books = [book({ title: 'The River: A Novel' })]
  const first = importClippings(parseClippings(clippings), books, [], 1000)
  assert.deepEqual([first.changes.length, first.duplicates, first.unmatched], [2, 0, 1])
  const [mark, loose] = first.changes.map(change => change.kind === 'annotation' ? change.record : {})
  assert.equal(mark!.type, 'HIGHLIGHT')
  assert.match(String(mark!.locator), /^text:kindle:/)
  assert.equal(loose!.type, 'NOTE')
  const there = [note({ text: 'The first passage, made “longer”' }), note({ text: '', note: 'A loose one' })]
  const again = importClippings(parseClippings(clippings), books, there, 1000)
  assert.deepEqual([again.changes.length, again.duplicates], [0, 2])
  // Not known which one is meant.
  assert.equal(importClippings(parseClippings(clippings), [...books, book({ syncId: 'c', title: 'The River' })], []).unmatched, 2)
})

test('the timer leaves breaks out and goes on while the app is closed', () => {
  let timer = startTimer('b', 10, 1000)
  assert.equal(elapsed(timer, 61_000), 60_000)
  timer = resumeTimer(pauseTimer(timer, 61_000), 600_000)
  assert.equal(elapsed(timer, 630_000), 90_000)
  const stopped = stopTimer(timer, 630_000)
  assert.deepEqual([elapsed(stopped, 999_999), stopped.stoppedAt], [90_000, 630_000])
  const session = (startPage: number, endPage: number, seconds: number, startedAt: number) => ({ id: String(startedAt), bookId: 'b', startedAt, endedAt: startedAt + 1, seconds, listened: 0, device: '', startPage, endPage })
  const printed = { ...book(), pages: 100, percent: 0.4 }
  // The oldest of six and one without a step forward do not count.
  const sessions = [session(0, 90, 60, 1), ...[2, 3, 4, 5, 6].map(at => session(10, 20, 600, at)), session(20, 20, 600, 7)]
  assert.deepEqual(printedPace(sessions, printed), { perHour: 60, left: 3600, pages: 50, sessions: 5 })
  assert.equal(printedPace([], printed), null)
})

test('smart shelves follow the rules made on Android', () => {
  const day = 86_400_000
  const books = [
    book({ syncId: 'z', title: 'Zebra', author: 'Ann Lee', tagsCsv: 'Nature', readingPercent: 0.5, totalReadingSeconds: 900, lastReadAt: day }),
    book({ syncId: 'a', title: 'Ant', author: 'Ann Lee', tagsCsv: 'nature, small' }),
    book({ syncId: 'c', title: 'Cat', readingPercent: 1, finishedReadingAt: 5, totalReadingSeconds: 900 }),
  ]
  const rules = [
    { id: '1', name: 'Nature', tag: 'NATURE' }, { id: '2', name: 'Left', status: 'READING', dormantDays: 30 }, { id: '3', name: 'Done', status: 'FINISHED' },
    { id: '4', name: 'Noted', withNotes: true, author: 'lee' }, { id: '', name: 'Broken' }, { id: '5', name: 'Unread', status: 'UNREAD' },
  ]
  const shelves = (now: number) => smartShelves({ books, notes: [note({ bookId: 'a' }), note({ bookId: 'c' })], finishedFrom: 0.98 }, { 'library.smart_shelves': JSON.stringify(rules) }, now)
    .map(({ name, books }) => [name, books.map(({ id }) => id).join('')])
  assert.deepEqual(shelves(40 * day), [['Nature', 'az'], ['Left', 'z'], ['Done', 'c'], ['Noted', 'a'], ['Unread', 'a']])
  assert.deepEqual(shelves(20 * day)[1], ['Left', ''])
  assert.deepEqual(smartShelves({ books, notes: [], finishedFrom: 1 }, { 'library.smart_shelves': 'damaged' }, 0), [])
})

test('finish-by dates say what each day has to bring', () => {
  assert.deepEqual([...finishDates({ 'goals.finish_by': '{"b":"2026-01-10","c":"soon"}' })], [['b', '2026-01-10']])
  const now = new Date(2026, 0, 1, 23)
  const plan = (changes: Partial<Book>, date = '2026-01-10') => finishPlan({ ...book(), ...changes }, date, 0.98, now)
  assert.deepEqual(plan({ pages: 200, percent: 0.5 }), { kind: 'pages', amount: 10, days: 10 })
  assert.deepEqual(plan({ percent: 0.5, readSeconds: 6000 }), { kind: 'minutes', amount: 10, days: 10 })
  assert.deepEqual(plan({}), { kind: 'percent', amount: 10, days: 10 })
  assert.deepEqual(plan({}, '2026-01-01'), { kind: 'percent', amount: 100, days: 1 })
  assert.deepEqual(plan({}, '2025-12-31'), { kind: 'overdue' })
  assert.deepEqual(plan({ percent: 1 }, '2025-12-31'), { kind: 'finished' })
})

test('reading presets are checked like any other setting', () => {
  const [preset] = readingPresets({ 'reader.named_presets': JSON.stringify([{ id: '1', name: 'Evening', fontSize: 900, lineHeight: 1.8, fontFamily: 'SANS', margin: 4, theme: 'SEPIA', bold: true, align: 'LEFT', hyphenation: 'OFF', publisher: false }]) })
  const { fontSize, lineHeight, font, margin, theme, bold, align, hyphens, bookFonts } = readerSettings({}, preset!.style)
  assert.deepEqual([fontSize, lineHeight, font, margin, theme, bold, align, hyphens, bookFonts], [250, 1.8, 'SANS', 4, 'SEPIA', true, 'LEFT', 'OFF', false])
})

test('a series is one entry where its first book was', () => {
  const books = [
    book({ syncId: '1', title: 'Third', series: 'Malgudi', seriesNumber: '10' }), book({ syncId: '2', title: 'Alone', series: 'One' }), book({ syncId: '3', title: 'None' }),
    book({ syncId: '4', title: 'First', series: 'malgudi ', seriesNumber: '2' }), book({ syncId: '5', title: 'Extra', series: 'Malgudi' }),
  ]
  assert.deepEqual(withSeries(books).map(one => 'books' in one ? one.books.map(({ title }) => title) : one.title), [['First', 'Third', 'Extra'], 'Alone', 'None'])
  assert.equal(seriesKey(' Malgudi '), 'malgudi')
  assert.equal(inSeries([]).length, 0)
})

test('the search finds words anywhere and phrases as they are', () => {
  assert.deepEqual(queryParts(' River "old  Boat" “x y”'), ['river', 'old  boat', 'x y'])
  const books = [book({ title: 'The River', author: 'Narayan' }), book({ syncId: 'c', title: 'Boats' })]
  const view = { books, shelves: [{ id: 's', name: 'Holiday', books: [books[1]!], changedAt: 0 }], notes: [note({ text: 'the old boat', updatedAt: 1 }), note({ id: 'm', text: 'boat', note: 'old', updatedAt: 2 }), note({ id: 'p', text: 'old boat', popular: true })] } as unknown as LibraryView
  assert.deepEqual(findBooks(view, queryParts('narayan river')).map(({ id }) => id), ['b'])
  assert.deepEqual(findBooks(view, queryParts('holiday')).map(({ id }) => id), ['c'])
  assert.deepEqual(findNotes(view, queryParts('old boat')).map(({ id }) => id), ['m', 'n'])
  assert.deepEqual(findNotes(view, queryParts('"old boat"')).map(({ id }) => id), ['n'])
  assert.deepEqual([findBooks(view, []), findNotes(view, [])], [[], []])
  const found = findPassages(books[0]!, [{ title: 'One', path: '1', text: 'A Boat, a boat, a boat, a boat.' }, { title: 'Two', path: '2', text: 'nothing' }], ['boat'])
  assert.deepEqual(found.map(({ match, count }) => [match, count]), [['Boat', 4], ['boat', 4], ['boat', 4]])
})
