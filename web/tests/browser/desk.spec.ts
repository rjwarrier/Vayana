import { expect, test, type Page } from '@playwright/test'
import { FakeGitHub } from '../fake-github.ts'
import { manifestOf, openLibrary, publish, slices } from './connected.ts'

let fake: FakeGitHub
let port: string
const base = { createdAt: 1, updatedAt: 1, readingDisposition: 'READING' }

test.beforeEach(async () => {
  fake = new FakeGitHub()
  port = new URL(await fake.start()).port
  await publish(fake, 'books', { books: [
    { ...base, syncId: 'paper', fileHash: 'physical:p', title: 'Paper', format: 'PHYSICAL', pageEstimate: 200, readingPercent: 0.5, lastReadAt: 9 },
    { ...base, syncId: 'audio', fileHash: 'audio:a', title: 'Audio', format: 'AUDIOBOOK', readingPercent: 0.2, lastReadAt: 8 },
    ...[1, 2, 3, 4, 5].map(n => ({ syncId: `n${n}`, fileHash: `n${n}`, title: `Waiting ${n}`, format: 'EPUB', createdAt: n, updatedAt: 1, readNextAddedAt: n })),
  ] })
  const now = Date.now()
  await publish(fake, 'reading-sessions', { readingSessions: [
    { syncId: 's', bookSyncId: 'paper', startedAt: new Date(now).setHours(0, 0, 0, 0), endedAt: now, durationSeconds: 780, deviceName: 'Pixel' },
  ] })
})
test.afterEach(() => fake.stop())

const cards = (page: Page) => page.locator('.desk-card h3')
const dialog = (page: Page) => page.getByRole('dialog')
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
/** The newest status of a book that the web app has sent. */
const sent = (id: string) => fake.pushed.flatMap(({ files }) => [...files]).filter(([path]) => path.endsWith('/reading-progress.json'))
  .map(([, json]) => (Object.values(JSON.parse(json)).find(Array.isArray) as any[]).find(({ bookSyncId, syncId }) => (bookSyncId ?? syncId) === id)).at(-1)

test('the menu of a card takes the book off the desk, and finishing asks first', async ({ context }) => {
  const page = await openLibrary(context, port)
  await expect(cards(page)).toHaveText(['Paper', 'Audio'])
  await press(page, 'More options for Audio')
  await dialog(page).getByRole('button', { name: 'Pause book' }).click()
  await expect(cards(page)).toHaveText(['Paper'])
  await press(page, 'More options for Paper')
  await dialog(page).getByRole('button', { name: 'Mark finished' }).click()
  await expect(dialog(page)).toContainText('Finish this book?')
  await dialog(page).getByRole('button', { name: 'Cancel' }).click()
  await expect(cards(page)).toHaveCount(1)
  await dialog(page).getByRole('button', { name: 'Mark finished' }).click()
  await dialog(page).getByRole('button', { name: 'Mark finished' }).click()
  await expect(cards(page)).toHaveCount(0)
  await expect(page.getByText('Choose what you’re reading')).toBeVisible()
  await expect.poll(() => sent('audio')?.readingDisposition, { timeout: 25_000 }).toBe('PAUSED')
  await expect.poll(() => sent('paper')?.finishedReadingAt ?? 0, { timeout: 25_000 }).toBeGreaterThan(0)
})

test('a book is chosen for the desk, and formats narrow the cards', async ({ context }) => {
  const page = await openLibrary(context, port)
  await press(page, 'Add book')
  await dialog(page).getByLabel('Search books').fill('waiting 3')
  await dialog(page).getByRole('button', { name: 'Waiting 3' }).click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(cards(page).filter({ hasText: 'Waiting 3' })).toBeVisible()
  await press(page, 'Physical 1')
  await expect(cards(page)).toHaveText(['Paper'])
  await press(page, 'All 3')
  await expect(cards(page)).toHaveCount(3)
  await page.getByRole('button', { name: 'Log reading: Paper' }).click()
  await expect(dialog(page).getByLabel('Minutes')).toBeVisible()
})

test('today shows its sessions, the chart keeps its shape, and all books to read next can be seen', async ({ context }) => {
  const page = await openLibrary(context, port, true)
  await press(page, 'Today\'s sessions')
  await expect(dialog(page)).toContainText('13 min')
  await expect(dialog(page)).toContainText('Pixel')
  await page.keyboard.press('Escape')
  const chart = page.getByRole('button', { name: /Switch chart view/ })
  await expect(chart).toContainText('Line')
  await chart.click()
  await chart.click()
  await expect(page.locator('.plot .dot')).toHaveCount(7)
  await expect(page.locator('.plot .dot').last()).toHaveText('13')
  const next = page.locator('.next li')
  await expect(next).toHaveCount(3)
  await press(page, 'View all 5')
  await expect(next).toHaveCount(5)
  await page.reload()
  await expect(chart).toContainText('Heatmap')
})

test('syncs when asked, and says when it last did, also after opening the page without a network', async ({ context }) => {
  const page = await openLibrary(context, port, true)
  const last = page.locator('.last-sync')
  await expect(last).toHaveText(/^Last synced \d/)
  await publish(fake, 'books', { books: [{ ...base, syncId: 'new', fileHash: 'physical:n', title: 'From the phone', format: 'PHYSICAL', lastReadAt: 1 }] })
  // A changed slice always has a new path.
  const manifest = await manifestOf(fake, port)
  manifest.slices.books = 'vayana/snapshot-slices/7000/books.zip'
  fake.files.set(manifest.slices.books, fake.files.get(`${slices}/books.zip`)!)
  fake.files.set('vayana/snapshot-latest.json', Buffer.from(JSON.stringify(manifest)))
  fake.commit = 'c'.repeat(40)
  await press(page, 'Sync now')
  await expect(cards(page)).toHaveText(['From the phone'])
  await expect(page.getByRole('status').filter({ hasText: 'Last synced' })).toBeVisible()
  await page.evaluate(() => localStorage.setItem('vayana.synced', String(new Date(2026, 0, 2, 9, 5).getTime())))
  fake.intercept = (_, response) => {
    response.destroy()
    return true
  }
  await page.reload()
  await expect(last).toContainText('Jan 2, 2026')
})
