import { expect, test, type Page } from '@playwright/test'
import { FakeGitHub } from '../fake-github.ts'
import { manifestOf, openLibrary, publish, upload } from './connected.ts'

let fake: FakeGitHub
let port: string

test.beforeEach(async () => {
  fake = new FakeGitHub()
  port = new URL(await fake.start()).port
  await publish(fake, 'books', { books: Array.from({ length: 40 }, (_, n) =>
    ({ syncId: `b${n}`, fileHash: `b${n}`, title: `Book ${n}.`, format: 'EPUB', createdAt: n + 1, updatedAt: 1, lastReadAt: n === 7 ? 5 : 0, readingPercent: n === 7 ? 0.3 : 0 })) })
  await publish(fake, 'annotations', { annotations: [3, 4].map(n => ({
    syncId: `a${n}`, bookSyncId: `b${n}`, type: 'HIGHLIGHT', colorKey: 'yellow', locator: 'x', selectedText: `Passage of ${n}`, createdAt: n, updatedAt: n,
  })) })
})
test.afterEach(() => fake.stop())

const menu = (page: Page) => page.getByRole('navigation').getByRole('link')
const to = (page: Page, path: string) => page.evaluate(path => { location.hash = path }, path)
const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true })

test('a wide window has the rail of a tablet, a narrow one the bar of a phone', async ({ context }) => {
  const page = await openLibrary(context, port)
  await expect(menu(page)).toHaveText(['Desk', 'Books', 'Notes', 'Stats', 'Shelves', 'Recently deleted', 'Settings'])
  await page.setViewportSize({ width: 390, height: 800 })
  await expect(menu(page)).toHaveText(['Desk', 'Books', 'Notes', 'Stats'])
  // The others are in the bar at the top and with the books.
  await page.getByRole('link', { name: 'Search books' }).click()
  await expect(page.getByLabel('Search books')).toBeFocused()
  await page.getByRole('main').getByRole('link', { name: 'Shelves' }).click()
  await expect(title(page, 'Shelves')).toBeFocused()
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Books' })).toHaveAttribute('aria-current', 'page')
  await page.getByRole('link', { name: 'Settings' }).click()
  await page.getByRole('link', { name: 'Storage' }).click()
  await expect(title(page, 'Storage')).toBeFocused()
  for (const name of ['Settings', 'Shelves', 'Books']) {
    await page.getByRole('link', { name: 'Back', exact: true }).click()
    await expect(title(page, name)).toBeVisible()
  }
})

test('beside the list of books stands the one read last, then the one chosen', async ({ context }) => {
  const page = await openLibrary(context, port)
  await page.setViewportSize({ width: 1280, height: 720 })
  await to(page, '/books')
  await expect(title(page, 'Books')).toBeFocused()
  await expect(page.getByRole('heading', { level: 2, name: 'Book 7.' })).toBeVisible()
  const list = page.locator('.pane').first()
  const wanted = list.getByRole('link', { name: /^Book 5\./ })
  await wanted.scrollIntoViewIfNeeded()
  const place = await list.evaluate(({ scrollTop }) => scrollTop)
  expect(place).toBeGreaterThan(0)
  await wanted.click()
  await expect(title(page, 'Book 5.')).toBeFocused()
  await expect(wanted).toHaveAttribute('aria-current', 'true')
  expect(await list.evaluate(({ scrollTop }) => scrollTop)).toBe(place)
  // Upright, a tablet shows one at a time.
  await page.setViewportSize({ width: 1100, height: 1300 })
  await expect(list).toHaveCount(0)
  await expect(title(page, 'Book 5.')).toBeVisible()
})

test('the app can be told not to put a book beside the list', async ({ context }) => {
  const manifest = await manifestOf(fake, port)
  manifest.settings = { ...manifest.settings, 'appearance.landscape_two_column_layout': 'false' }
  fake.files.set('vayana/snapshot-latest.json', Buffer.from(JSON.stringify(manifest)))
  const page = await openLibrary(context, port)
  await page.setViewportSize({ width: 1280, height: 720 })
  await to(page, '/books')
  await expect(title(page, 'Books')).toBeVisible()
  await expect(page.locator('.pane')).toHaveCount(0)
})

test('notes and settings open beside their lists', async ({ context }) => {
  const page = await openLibrary(context, port)
  await to(page, '/notebook')
  await expect(page.locator('.note-books .words > b')).toHaveText(['Book 4.', 'Book 3.'])
  await page.getByRole('link', { name: /Book 3/ }).click()
  await expect(page.getByText('Passage of 3')).toBeVisible()
  await expect(page.locator('.note-books .words > b')).toHaveCount(2)
  await page.setViewportSize({ width: 390, height: 800 })
  await expect(page.getByText('Passage of 3')).toBeVisible()
  await page.getByRole('link', { name: 'Back', exact: true }).click()
  await expect(page.locator('.note-books .words > b')).toHaveCount(2)
  await page.setViewportSize({ width: 1000, height: 700 })
  await to(page, '/settings')
  await expect(page.getByText('reader/library (main)')).toBeVisible()
  await page.getByRole('link', { name: 'App language' }).click()
  await expect(title(page, 'App language')).toBeFocused()
  await expect(page.getByRole('link', { name: 'Storage' })).toBeVisible()
})

test('Read and Keep offline are in one row, on a phone too', async ({ context }) => {
  await publish(fake, 'books', { books: [{ syncId: 'b', fileHash: 'h', title: 'A book', format: 'EPUB', createdAt: 1, updatedAt: 1, fileAsset: await upload(fake, Buffer.from('x')) }] })
  const page = await openLibrary(context, port)
  await to(page, '/book/b')
  for (const width of [1280, 700, 390, 360]) {
    await page.setViewportSize({ width, height: 700 })
    // The menu takes its new place a moment after the window has its new size.
    await expect.poll(() => page.locator('.about .actions > *').evaluateAll(buttons =>
      new Set(buttons.map(button => button.getBoundingClientRect().top)).size), `at ${width}`).toBe(1)
  }
})

test('one book being read leaves no hole on a wide desk', async ({ context }) => {
  await publish(fake, 'books', { books: Array.from({ length: 12 }, (_, id) =>
    ({ syncId: `b${id}`, fileHash: `b${id}`, title: `Book ${id}.`, format: 'EPUB', createdAt: 1, updatedAt: 1, ...id === 0 && { readingDisposition: 'READING', lastReadAt: 5 } })) })
  const page = await openLibrary(context, port)
  await page.setViewportSize({ width: 1800, height: 930 })
  const added = page.locator('.added')
  await expect(page.locator('.columns .desk-card')).toHaveCount(1)
  const card = (await page.locator('.current').boundingBox())!
  const news = (await added.boundingBox())!
  expect(news.x).toBe(card.x)
  expect(news.y - card.y - card.height).toBeLessThan(60)
  await page.setViewportSize({ width: 390, height: 800 })
  await expect(page.locator('.page > section h2')).toHaveText(['Today', /^Currently reading/, 'Read next', 'Recently added'])
})

test('About names the maker, the build and the other apps', async ({ context }) => {
  const page = await openLibrary(context, port)
  await to(page, '/settings')
  await page.getByRole('link', { name: /^About/ }).click()
  await expect(title(page, 'About')).toBeFocused()
  await expect(page.getByText('From the Labs of RJ')).toBeVisible()
  await expect(page.getByText('v0.97.4', { exact: true })).toBeVisible()
  await expect(page.getByText(/^Build [0-9a-f]{7,}\+?$/)).toBeVisible()
  await expect(page.getByRole('link', { name: 'Support Dev' })).toHaveAttribute('href', 'https://www.buymeacoffee.com/ranjithj')
  await expect(page.locator('.apps a')).toHaveCount(4)
})

test('a menu of the desk stays open while the window changes its shape', async ({ context }) => {
  await publish(fake, 'books', { books: [{ syncId: 'b1', fileHash: 'h1', title: 'Turned', format: 'EPUB', createdAt: 1, updatedAt: 1, readingDisposition: 'READING', lastReadAt: 5 }] })
  const page = await openLibrary(context, port)
  const menu = page.getByRole('dialog', { name: 'Turned' })
  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(page.locator('.columns')).toHaveCount(1)
  await page.locator('.desk-card .more').click()
  await expect(menu).toBeVisible()
  await page.setViewportSize({ width: 390, height: 800 })
  await expect(page.locator('.columns')).toHaveCount(0)
  await expect(menu.getByRole('button', { name: 'Pause book' })).toBeVisible()
  // On a phone it is at the bottom.
  await expect.poll(async () => { const box = (await menu.boundingBox())!; return Math.round(box.y + box.height) }).toBe(800)
})

test('a very long word does not make a narrow screen scroll sideways', async ({ context }) => {
  const long = 'Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft'
  const now = Date.now()
  await publish(fake, 'books', { books: [{ syncId: 'l', fileHash: 'l', title: long, author: long, format: 'EPUB', createdAt: 1, updatedAt: 1, readingDisposition: 'READING', totalReadingSeconds: 900 }] })
  await publish(fake, 'reading-sessions', { readingSessions: [{ syncId: 's', bookSyncId: 'l', startedAt: now - 700_000, endedAt: now, durationSeconds: 700, deviceName: long }] })
  const page = await openLibrary(context, port)
  await page.setViewportSize({ width: 320, height: 640 })
  for (const path of ['/', '/statistics', '/book/l']) {
    await to(page, path)
    await expect(page.getByText(long).first()).toBeAttached()
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth), path).toBe(320)
  }
})
