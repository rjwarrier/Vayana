import { writeFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { FakeGitHub } from '../fake-github.ts'
import { openLibrary, publish, upload } from './connected.ts'

let fake: FakeGitHub
let port: string
test.beforeEach(async () => {
  fake = new FakeGitHub()
  port = new URL(await fake.start()).port
})
test.afterEach(() => fake.stop())

const book = (id: string, changes: object = {}) =>
  ({ syncId: id, title: `Book ${id}`, format: 'EPUB', createdAt: 1000, updatedAt: 1000, fileHash: `hash-${id}`, ...changes })
const go = (page: Page, path: string) => page.evaluate(path => { location.hash = path }, path)
const sent = (): any[] => {
  const json = fake.pushed.flatMap(({ files }) => [...files]).findLast(([path]) => path.endsWith('/reading-progress.json'))?.[1]
  return json ? (Object.values(JSON.parse(json)).find(Array.isArray) as any[]).filter(({ readNextAddedAt, syncId }) => readNextAddedAt && /^[a-e]$/.test(syncId)) : []
}
const Soon = { timeout: 15_000 }

test('Read next is put in order, pinned and sent as one queue', async ({ context }) => {
  await publish(fake, 'reading-progress', { books: [] })
  await publish(fake, 'books', { books: ['a', 'b', 'c'].map((id, n) => book(id, { readNextAddedAt: n + 1, readNextUpdatedAt: n + 1 })) })
  const page = await openLibrary(context, port)
  await page.getByRole('button', { name: 'Manage Read Next' }).click()
  const sheet = page.getByRole('dialog')
  const titles = sheet.locator('.queue b')
  await expect(titles).toHaveText(['Book a', 'Book b', 'Book c'])
  await expect(sheet.getByRole('button', { name: 'Move Book a up' })).toBeDisabled()
  await sheet.getByRole('button', { name: 'Move Book c up' }).click()
  await expect(titles).toHaveText(['Book a', 'Book c', 'Book b'])
  await expect(sheet.getByRole('button', { name: 'Move Book c up' })).toBeFocused()
  await sheet.getByRole('button', { name: 'Pin next read: Book b' }).click()
  await expect(titles).toHaveText(['Book b', 'Book a', 'Book c'])
  await expect(sheet.getByRole('button', { name: 'Unpin: Book b' })).toBeFocused()
  // A pinned book does not mix with the others.
  await expect(sheet.getByRole('button', { name: 'Move Book b down' })).toBeDisabled()
  await expect(sheet.getByRole('button', { name: 'Move Book a up' })).toBeDisabled()
  await page.setViewportSize({ width: 320, height: 640 })
  expect(await sheet.evaluate(({ scrollWidth, clientWidth }) => scrollWidth - clientWidth)).toBe(0)
  await page.screenshot({ path: test.info().outputPath('queue-phone.png') })
  await sheet.getByRole('button', { name: 'Remove from queue: Book a' }).click()
  await expect(titles).toHaveText(['Book b', 'Book c'])
  await expect.poll(() => sent().sort((x, y) => Number(y.readNextPinned) - Number(x.readNextPinned) || x.readNextAddedAt - y.readNextAddedAt)
    .map(({ syncId, readNextPinned }) => [syncId, readNextPinned]), Soon).toEqual([['b', true], ['c', false]])
  await sheet.getByRole('button', { name: 'Remove from queue: Book b' }).click()
  await sheet.getByRole('button', { name: 'Remove from queue: Book c' }).click()
  await expect(sheet).toContainText('Your queue is empty.')
})

test('a book that breaks the series being read is only queued after a question', async ({ context }) => {
  const series = { series: 'Tales' }
  await publish(fake, 'books', { books: [
    book('a', { ...series, seriesNumber: '1', readingDisposition: 'READING', lastReadAt: 5, readingPercent: 0.5 }), book('b', { ...series, seriesNumber: '2' }), book('c'),
  ] })
  const page = await openLibrary(context, port)
  await go(page, '/book/c')
  const add = page.getByRole('button', { name: 'Add to Read next' })
  const sheet = page.getByRole('dialog', { name: 'Break series order?' })
  await add.click()
  await expect(sheet).toContainText('You are currently reading "Book a", Book No. 1 in the series "Tales". The next book in that series is "Book b". You are about to queue "Book c"')
  await sheet.evaluate(sheet => Promise.all(sheet.getAnimations({ subtree: true }).map(({ finished }) => finished)))
  await page.screenshot({ path: test.info().outputPath('warning.png') })
  await sheet.getByRole('button', { name: 'Cancel' }).click()
  await expect(add).toBeVisible()
  await add.click()
  await sheet.getByRole('button', { name: 'Follow current series' }).click()
  await expect(sheet).toHaveCount(0)
  await expect(add).toBeVisible()
  await add.click()
  await sheet.getByRole('button', { name: 'Queue anyway' }).click()
  await expect(page.getByRole('button', { name: 'Remove from Read next' })).toBeVisible()
  await go(page, '/book/b')
  await expect(page.getByRole('button', { name: 'Remove from Read next' })).toBeVisible()
})

test('the year becomes a picture with the covers of its books', async ({ context }) => {
  const now = Date.now()
  const picture = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64')
  const coverAsset = await upload(fake, picture)
  await publish(fake, 'books', { books: Array.from({ length: 7 }, (_, n) => book(`y${n}`, {
    title: ['Dune', 'A very long title that has to go over several lines and then some more', 'Emma', 'Piranesi', 'Kim', 'Ulysses', 'She'][n], author: n % 2 ? 'Ann Author' : 'Somebody Else',
    finishedReadingAt: now - n * 1000, readingPercent: 1, totalReadingSeconds: 7200, pageEstimate: 200 + n * 50, ...n === 0 && { coverAsset },
  })) })
  await publish(fake, 'reading-sessions', { readingSessions: [{ syncId: 's', bookSyncId: 'y0', startedAt: now - 60_000, endedAt: now, durationSeconds: 7200 }] })
  const page = await openLibrary(context, port)
  await go(page, '/year')
  await page.getByRole('button', { name: 'Share image' }).click()
  const sheet = page.getByRole('dialog')
  const canvas = sheet.getByRole('img', { name: '7 books finished' })
  await expect(canvas).toHaveAttribute('data-covers', '1')
  for (const [name, height] of [['Statistics', 1920], ['Square', 1080], ['Cover wall', 1920]] as const) {
    await sheet.getByRole('button', { name, exact: true }).click()
    await expect.poll(() => canvas.evaluate((canvas: HTMLCanvasElement) => [canvas.width, canvas.height])).toEqual([1080, height])
    const png = await canvas.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL().split(',')[1]!)
    writeFileSync(test.info().outputPath(`${name.replace(' ', '-')}.png`), Buffer.from(png, 'base64'))
  }
  await page.evaluate(() => { Object.defineProperty(navigator, 'canShare', { value: undefined }) })
  await sheet.getByRole('button', { name: 'Statistics', exact: true }).click()
  const saved = page.waitForEvent('download')
  await sheet.getByRole('button', { name: 'Save image' }).click()
  expect((await saved).suggestedFilename()).toBe(`year-in-books-${new Date().getFullYear()}.png`)
})
