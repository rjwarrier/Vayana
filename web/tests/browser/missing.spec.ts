import { readFile } from 'node:fs/promises'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { FakeGitHub } from '../fake-github.ts'
import { openLibrary, publish } from './connected.ts'

let fake: FakeGitHub
let port: string
test.beforeEach(async () => {
  fake = new FakeGitHub()
  port = new URL(await fake.start()).port
})
test.afterEach(() => fake.stop())

const Soon = { timeout: 20_000 }
const go = (page: Page, path: string) => page.evaluate(path => { location.hash = path }, path)
/** The newest version of a list that the web app has sent. */
function sent(slice: string): any[] {
  const text = fake.pushed.flatMap(({ files }) => [...files]).findLast(([path]) => path.endsWith(`/${slice}.json`))?.[1]
  return text ? Object.values(JSON.parse(text)).find(Array.isArray) as any[] : []
}
async function open(context: BrowserContext, slices: Record<string, object>, path: string): Promise<Page> {
  for (const [slice, records] of Object.entries(slices)) await publish(fake, slice, records)
  const page = await openLibrary(context, port)
  await go(page, path)
  return page
}
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 2, name, exact: true })

test('marks a word as known, deletes one, and takes the words out', async ({ context }) => {
  const card = (word: string, createdAt: number) => ({ syncId: word, word, definition: `Meaning of ${word}`, bookTitle: 'A book', createdAt, known: false, future: 'kept' })
  const page = await open(context, { 'vocabulary-cards': { vocabularyCards: [card('first', 1), card('second', 2)] } }, '/words')
  await page.getByRole('button', { name: 'Show the definition' }).click()
  await page.getByRole('button', { name: 'I know this word' }).click()
  await expect(heading(page, 'second')).toBeFocused()
  await page.getByRole('button', { name: 'Show the definition' }).click()
  await page.getByRole('button', { name: 'Delete word' }).click()
  const sheet = page.getByRole('dialog', { name: 'Delete “second”?' })
  await sheet.getByRole('button', { name: 'Cancel' }).click()
  await expect(heading(page, 'second')).toBeVisible()
  await page.getByRole('button', { name: 'Delete word' }).click()
  await sheet.getByRole('button', { name: 'Delete word' }).click()
  await expect(heading(page, 'Nice work')).toBeVisible()
  await expect.poll(() => sent('tombstones').filter(({ entityType }) => entityType === 'vocabulary_card').map(({ syncId }) => syncId), Soon).toEqual(['second'])
  expect(sent('vocabulary-cards')).toEqual([{ ...card('first', 1), known: true, lastReviewedAt: expect.any(Number) }])
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'For Anki (CSV)' }).click()])
  expect(file.suggestedFilename()).toBe('vayana-vocabulary.csv')
  expect(await readFile(await file.path(), 'utf8')).toContain('"first","Meaning of first","","A book"\n')
})

test('lists looked-up words, hides known ones and removes one everywhere', async ({ context }) => {
  const page = await open(context, {
    'vocabulary-cards': { vocabularyCards: [{ syncId: 'k', word: 'Known', definition: 'x', createdAt: 1, known: true }] },
    'word-lookup-counters': { wordLookupCounters: [
      { word: 'quiet', writerOrigin: 'Phone', count: 2, lastLookedUpAt: 5 }, { word: 'quiet', writerOrigin: 'Kindle', count: 1, lastLookedUpAt: 6 },
      { word: 'known', writerOrigin: 'Phone', count: 1, lastLookedUpAt: 5 }, { word: 'slip', writerOrigin: 'Phone', count: 1, lastLookedUpAt: 5 },
    ] },
  }, '/statistics')
  await expect(page.getByText('You know 1 of 1 saved words.')).toBeVisible()
  await page.getByRole('link', { name: 'See all' }).click()
  await expect(page.getByText('3 words, looked up 5 times')).toBeVisible()
  await expect(page.locator('.looked-up li')).toHaveCount(2)
  await page.getByLabel('Hide known words (1)').uncheck()
  await expect(page.locator('.looked-up li')).toHaveCount(3)
  await page.getByRole('button', { name: 'Remove slip' }).click()
  await expect(page.getByText('2 words, looked up 4 times')).toBeFocused()
  await expect.poll(() => sent('word-lookup-counters').map(({ word }) => word), Soon).toEqual(['quiet', 'quiet', 'known'])
  expect(sent('tombstones')).toContainEqual({ syncId: 'word:slip', entityType: 'word_lookup', deletedAt: expect.any(Number) })
})

const highlight = (id: number) => ({ syncId: `h${id}`, bookSyncId: 'b', type: 'HIGHLIGHT', colorKey: 'yellow', locator: `epubcfi(/6/${id})`, selectedText: `Passage ${id}`, createdAt: id, updatedAt: id })

test('brings highlights back, and keeps when in this browser only', async ({ context }) => {
  const page = await open(context, { books: { books: [{ syncId: 'b', title: 'A book', format: 'EPUB', createdAt: 1 }] }, annotations: { annotations: [highlight(1), highlight(2)] } }, '/')
  await expect(page.getByText('(2 due)')).toBeVisible()
  await page.getByRole('link', { name: 'Highlight review' }).click()
  await expect(page.getByText('Passage 1')).toBeVisible()
  await page.getByRole('button', { name: 'Got it' }).click()
  await expect(page.getByText('Passage 2')).toBeVisible()
  await expect(heading(page, 'A book')).toBeFocused()
  await page.getByRole('button', { name: 'Know it well' }).click()
  await expect(heading(page, 'That\'s this round')).toBeVisible()
  await go(page, '/')
  await page.getByRole('link', { name: 'Highlight review' }).click()
  await expect(heading(page, 'All caught up')).toBeVisible()
  await page.getByRole('button', { name: 'Review today\'s highlights anyway' }).click()
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(page.getByText('A new set is waiting tomorrow.')).toBeVisible()
  expect(Object.values(await page.evaluate(() => JSON.parse(localStorage.getItem('vayana.highlights')!))).map((one: any) => one.intervalDays)).toEqual([1, 4])
  expect(fake.pushed).toEqual([])
})

test('the year, tags, authors and series', async ({ context }) => {
  const now = Date.now()
  const page = await open(context, {
    books: { books: [
      { syncId: 'a', title: 'Dune', author: 'Frank Herbert', series: 'Dune', tagsCsv: 'Desert', format: 'PHYSICAL', pageEstimate: 600, createdAt: 1, readingPercent: 1, totalReadingSeconds: 7200, finishedReadingAt: now },
      { syncId: 'b', title: 'Dune Messiah', author: 'Frank Herbert', series: 'Dune', tagsCsv: 'desert', format: 'EPUB', createdAt: 1 },
    ] },
    'reading-sessions': { readingSessions: [{ syncId: 's', bookSyncId: 'a', startedAt: now - 60_000, endedAt: now, durationSeconds: 7200 }] },
  }, '/statistics')
  await expect(page.getByText('Most read: Frank Herbert (2 h 0 min)')).toBeVisible()
  await expect(page.getByText('Dune: 1 of 2 finished')).toBeVisible()
  await expect(page.getByRole('row', { name: 'Desert 2 2 h 0 min' })).toBeVisible()
  await page.getByRole('link', { name: 'See your year' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Your year in books' })).toBeFocused()
  await expect(page.getByText('Dune (600 pages)')).toBeVisible()
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.getByRole('button', { name: 'Copy as text' }).click()
  await expect(page.getByText('Copied.')).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`My ${new Date().getFullYear()} in books: 1 finished, 2 h 0 min reading, longest streak 1 day. #Vayana`)
})

const printed = { syncId: 'p', title: 'On paper', format: 'PHYSICAL', fileHash: 'physical:p', createdAt: 1, updatedAt: 1, pageEstimate: 200, readingPercent: 0.2, totalReadingSeconds: 600, future: 'kept' }

test('enters a session with a printed book by hand, and deletes it again', async ({ context }) => {
  const page = await open(context, { books: { books: [printed] }, 'reading-sessions': { readingSessions: [] } }, '/book/p')
  await page.getByRole('button', { name: 'Add session manually' }).click()
  const sheet = page.getByRole('dialog', { name: 'Add session manually' })
  await expect(sheet.getByLabel('Starting page')).toHaveValue('40')
  await sheet.getByLabel('Day').fill('2026-01-05')
  await sheet.getByLabel('Started at').fill('20:00')
  await sheet.getByLabel('Minutes').fill('45')
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(sheet.getByRole('alert')).toContainText('Check the time and the pages')
  await sheet.getByLabel('Ending page').fill('60')
  await expect(sheet.getByLabel('Update current page')).toBeChecked()
  await sheet.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('cell', { name: '45 min' })).toBeVisible()
  await expect.poll(() => sent('books')[0], Soon).toMatchObject({ readingPercent: 0.3, totalReadingSeconds: 3300, future: 'kept' })
  expect(sent('reading-sessions')).toEqual([expect.objectContaining({ bookSyncId: 'p', durationSeconds: 2700, startPage: 40, endPage: 60, startedAt: new Date(2026, 0, 5, 20).getTime() })])
  await page.getByRole('button', { name: /^Delete the session of/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByRole('cell', { name: '45 min' })).toHaveCount(0)
  await expect.poll(() => sent('books')[0]?.totalReadingSeconds, Soon).toBe(600)
  expect(sent('reading-sessions')).toEqual([])
})

test('a printed book becomes an audiobook', async ({ context }) => {
  const page = await open(context, { books: { books: [{ ...printed, physicalOwnership: 'BORROWED', borrowReturnAt: 5 }] } }, '/book/p')
  await page.getByRole('button', { name: 'Pages and dates' }).click()
  await page.getByRole('dialog').getByLabel('Kind').selectOption('Audiobook')
  await expect(page.getByRole('dialog').getByLabel('It is borrowed')).toHaveCount(0)
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect.poll(() => sent('books')[0]?.format, Soon).toBe('AUDIOBOOK')
  const [{ physicalOwnership, borrowReturnAt, readingPercent }] = sent('books')
  expect([physicalOwnership, borrowReturnAt, readingPercent]).toEqual([undefined, undefined, 0.2])
})
