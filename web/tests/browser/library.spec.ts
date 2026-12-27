import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { assetPath, encryptAsset, passphraseKey } from '../../src/crypto/envelope.ts'
import { zipSlice } from '../../src/sync/zip.ts'
import { FakeGitHub } from '../fake-github.ts'

const setupFile = fileURLToPath(new URL('../golden/library/setup.json.enc.bin', import.meta.url))
const passphrase = 'golden-passphrase-\u263a'
const slices = 'vayana/snapshot-slices/4000'
let fake: FakeGitHub
let address: string

test.beforeEach(async () => {
  fake = new FakeGitHub()
  address = `/tests/browser/app.html?${new URL(await fake.start()).port}`
})
test.afterEach(() => fake.stop())

async function open(context: BrowserContext, keep = false, prepare = async (_: Page) => {}): Promise<Page> {
  const page = await context.newPage()
  await prepare(page)
  await page.goto(address)
  await page.getByLabel('Setup file from Android').setInputFiles(setupFile)
  await page.getByLabel('Sync passphrase').fill(passphrase)
  if (keep) await page.getByLabel('Keep this browser unlocked').check()
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible()
  return page
}
const go = async (page: Page, name: string) => {
  await page.getByRole('navigation').getByRole('link', { name }).click()
  await expect(page.getByRole('heading', { level: 1, name })).toBeFocused()
}
const publish = async (file: string, records: object) =>
  void fake.files.set(`${slices}/${file}.zip`, Buffer.from(await zipSlice(JSON.stringify(records))))
const titles = (page: Page) => page.locator('main li .words > b').allTextContents()
const assets = () => fake.requests.filter(request => request.includes('/vayana/assets/'))

test('home shows what is being read, what is next and what is new', async ({ context }) => {
  const now = Date.now()
  await publish('reading-sessions', { readingSessions: [
    { syncId: 's', bookSyncId: 'reading', startedAt: new Date().setHours(0, 0, 0, 0), endedAt: now, durationSeconds: 660, deviceName: 'Pixel' },
  ] })
  const page = await open(context)
  const row = (name: string) => page.locator('section', { has: page.getByRole('heading', { name }) })
  await expect(row('Continue reading').getByRole('link')).toHaveText([/Title of finished.*Reading/])
  await expect(row('Read next')).toHaveCount(0) // the Kindle took the only one off the list
  await expect(row('Recently added').getByRole('link')).toHaveCount(8)
  await expect(page.getByText('11 of 20 minutes read')).toBeVisible()
  await expect(page.getByText('Title of deleted')).toHaveCount(0)
})

test('searches, filters and comes back to the same book', async ({ context }) => {
  const page = await open(context)
  await go(page, 'Books')
  await expect(page.getByText('8 books')).toBeVisible()
  await page.getByLabel('Search books').fill('NARAYAN')
  expect(await titles(page)).toEqual(['Title of reading'])
  await page.getByRole('button', { name: 'Clear search and filters' }).click()
  await page.getByLabel('Status').selectOption('Paused')
  expect(await titles(page)).toEqual(['Title of paused'])
  await page.getByLabel('Status').selectOption('Any')
  await page.getByLabel('Sort by').selectOption('Title')
  await page.getByLabel('Descending').uncheck()
  await page.getByLabel('Show as list').check()
  const sorted = await titles(page)
  expect(sorted).toEqual([...sorted].sort())

  await page.getByLabel('Search books').fill('title of r')
  await page.getByRole('link', { name: 'Title of rated-later-here' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Title of rated-later-here' })).toBeFocused()
  await expect(page.getByText('5 out of 5')).toBeVisible()
  await page.goBack()
  await expect(page.getByLabel('Search books')).toHaveValue('title of r')
  await expect(page.getByRole('link', { name: 'Title of rated-later-here' })).toBeFocused()

  // The order is remembered in this browser, the search is not.
  await page.reload()
  await page.getByLabel('Sync passphrase').fill(passphrase)
  await page.getByRole('button', { name: 'Unlock' }).click()
  await expect(page.getByLabel('Search books')).toHaveValue('')
  await expect(page.getByLabel('Sort by')).toHaveValue('title')
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toMatch(/title of/i)
})

test('a book shows its details, and its shelf and tags lead to their books', async ({ context }) => {
  await publish('books', { books: [
    { syncId: 'a', title: 'One', author: 'Someone', series: 'Set', seriesNumber: '2', tagsCsv: 'red, blue', format: 'EPUB', rating: 4.5,
      description: '<p>First &amp; last.</p><img src="/tests/leak.png" onerror="window.ran=1"><script>window.ran=1</script>',
      totalReadingSeconds: 5400, readingPercent: 0.4, createdAt: 1, lastReadAt: 2 },
    { syncId: 'reading', title: 'Two', tagsCsv: 'Red', format: 'PHYSICAL', createdAt: 2, readNextAddedAt: 5 },
  ] })
  const page = await open(context)
  let leaked = false
  await page.route('**/leak.png', route => {
    leaked = true
    return route.abort()
  })
  await expect(page.locator('section', { hasText: 'Read next' }).getByRole('link')).toHaveText([/Two/])
  await go(page, 'Books')
  await page.getByRole('link', { name: 'One' }).click()
  await expect(page.getByText('Set, book 2')).toBeVisible()
  await expect(page.getByText('Reading · 40%')).toBeVisible()
  await expect(page.getByText('1 h 30 min')).toBeVisible()
  await expect(page.getByText('First & last.')).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { ran?: number }).ran)).toBeUndefined()
  expect(leaked).toBe(false)
  await page.getByRole('link', { name: 'red' }).click()
  await expect(page.getByLabel('Tag')).toHaveValue('red')
  expect((await titles(page)).sort()).toEqual(['One', 'Two'])

  await go(page, 'Shelves')
  await page.getByRole('link', { name: /Favourites.*1 book/ }).click()
  await expect(page.getByLabel('Shelf')).toHaveValue('shelf-1')
  expect(await titles(page)).toEqual(['Two'])
})

test('the notebook shows own notes first and popular quotes on request', async ({ context }) => {
  const quote = { bookSyncId: 'reading', type: 'UNDERLINE', colorKey: 'popular', locator: 'goodreads-quote:1', createdAt: 1, updatedAt: 1 }
  await publish('community-quotes-0', { annotations: [{ ...quote, syncId: 'q', selectedText: 'What everyone marks', readerNote: '12 highlights' }] })
  await publish('annotations', { annotations: Array.from({ length: 150 }, (_, index) => ({
    syncId: `n${index}`, bookSyncId: 'reading', type: index ? 'HIGHLIGHT' : 'BOOKMARK', colorKey: 'blue', locator: 'epubcfi(/6/2)',
    selectedText: index ? `Passage ${index}` : '', chapterTitle: 'One', createdAt: 1_000 + index, updatedAt: 1_000 + index,
  })) })
  const page = await open(context)
  await go(page, 'Notebook')
  await expect(page.getByText('150 notes')).toBeVisible()
  await expect(page.getByText('Bookmark without text')).toBeVisible()
  await expect(page.locator('.notes li')).toHaveCount(100)
  await page.getByRole('button', { name: 'Show more' }).click()
  await expect(page.locator('.notes li')).toHaveCount(150)
  await page.getByLabel('Search notes').fill('passage 14')
  await expect(page.getByText('11 notes')).toBeVisible()
  await expect(page.getByText('Highlight, blue · One').first()).toBeVisible()
  await page.getByLabel('Search notes').fill('')
  await page.getByLabel('Popular quotes instead').check()
  await expect(page.locator('.notes li')).toHaveText([/What everyone marks/])
})

/** A PNG of one colour. */
function png(width: number, height: number): Buffer {
  const crc = (data: Buffer) => {
    let value = ~0
    for (const byte of data) {
      value ^= byte
      for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0)
    }
    return ~value >>> 0
  }
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const [length, check] = [Buffer.alloc(4), Buffer.alloc(4)]
    length.writeUInt32BE(data.length)
    check.writeUInt32BE(crc(body))
    return Buffer.concat([length, body, check])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2], 8)
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 120)])
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(Array(height).fill(row)))), chunk('IEND', Buffer.alloc(0)),
  ])
}

test('covers are fetched when they come on the screen, and only once', async ({ context }) => {
  const key = await passphraseKey(passphrase)
  const image = png(800, 1200)
  const covers = await Promise.all(Array.from({ length: 40 }, () => encryptAsset(new Uint8Array(image), key)))
  for (const { asset, envelope } of covers) fake.files.set(assetPath(asset), Buffer.from(envelope))
  // One is damaged: its book keeps the plain cover.
  fake.files.set(assetPath(covers[39]!.asset), Buffer.from('damaged'))
  await publish('books', { books: covers.map(({ asset }, index) =>
    ({ syncId: `b${index}`, title: `Book ${index}`, format: 'EPUB', createdAt: index + 1, coverAsset: asset })) })
  const page = await open(context, true)
  await page.setViewportSize({ width: 700, height: 500 })
  await go(page, 'Books')
  const cover = (index: number) => page.getByRole('link', { name: `Book ${index} `, exact: false }).first().locator('.cover img')
  await expect(cover(38)).toBeVisible()
  expect(await cover(38).evaluate((shown: HTMLImageElement) => [shown.naturalWidth, shown.naturalHeight])).toEqual([320, 480])
  await expect(page.getByRole('link', { name: 'Book 39' }).locator('.cover b')).toHaveText('Book 39')
  await page.waitForTimeout(500)
  expect(new Set(assets()).size).toBeLessThan(30)
  await page.getByRole('link', { name: 'Book 0' }).scrollIntoViewIfNeeded()
  await expect(cover(0)).toBeVisible()

  fake.requests.length = 0
  await page.reload()
  await expect(cover(38)).toBeVisible()
  expect(assets().filter(request => !request.includes(covers[39]!.asset.id))).toEqual([])
})

test('changes appear by themselves, and being offline is only mentioned', async ({ context }) => {
  const page = await open(context, false, page => page.clock.install())
  await publish('books', { books: [{ syncId: 'new', title: 'A new book', format: 'EPUB', createdAt: 1 }] })
  // A changed slice always has a new path.
  const manifest = JSON.parse(await page.evaluate(async at => (await fetch(at, {
    headers: { Authorization: 'Bearer golden-token-not-real' },
  })).text(), `/api/${address.split('?')[1]}/repos/reader/library/contents/vayana/snapshot-latest.json?ref=${fake.commit}`))
  manifest.slices.books = 'vayana/snapshot-slices/7000/books.zip'
  fake.files.set(manifest.slices.books, fake.files.get(`${slices}/books.zip`)!)
  fake.files.set('vayana/snapshot-latest.json', Buffer.from(JSON.stringify(manifest)))
  fake.commit = 'c'.repeat(40)
  await page.clock.runFor(5 * 60_000)
  await expect(page.getByText('A new book').first()).toBeVisible()

  fake.intercept = request => {
    request.socket.destroy()
    return true
  }
  await page.clock.runFor(5 * 60_000)
  await expect(page.getByText('GitHub cannot be reached')).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByText('A new book').first()).toBeVisible()
  fake.intercept = () => false
  await page.evaluate(() => dispatchEvent(new Event('online')))
  await expect(page.getByText('GitHub cannot be reached')).toHaveCount(0)
})

test('2,000 books: opening, searching and scrolling', async ({ context }) => {
  await publish('books', { books: Array.from({ length: 2_000 }, (_, index) => ({
    syncId: `b${index}`, title: `Book number ${index}`, author: `Author ${index % 90}`, format: 'EPUB', createdAt: index + 1,
    description: 'Some words of about the usual length. '.repeat(12), tagsCsv: `tag${index % 40}`,
    totalReadingSeconds: index % 3 ? 900 : 0, readingPercent: (index % 100) / 100,
  })) })
  const page = await open(context)
  const measured = await page.evaluate(async () => {
    const drawn = () => new Promise<number>(resolve => requestAnimationFrame(() => setTimeout(() => resolve(performance.now()))))
    let start = performance.now()
    location.hash = '#/books'
    while (!document.querySelector('.covers li:nth-child(100)') || !document.querySelector('.search')) await drawn()
    const open = await drawn() - start
    const search = document.querySelector<HTMLInputElement>('.search')!
    const type = async (value: string) => {
      start = performance.now()
      search.value = value
      search.dispatchEvent(new Event('input', { bubbles: true }))
      return await drawn() - start
    }
    const typed = [await type('n'), await type('number 19'), await type('')]
    const frames: number[] = []
    let last = await drawn()
    const count = () => document.querySelectorAll('.covers li').length
    const left = () => document.documentElement.scrollHeight - innerHeight - scrollY
    for (let step = 0; step < 300 && (count() < 2_000 || left() > 5); step++) {
      scrollBy(0, 1_000)
      const now = await drawn()
      frames.push(now - last)
      last = now
    }
    frames.sort((a, b) => a - b)
    return { open, search: Math.max(...typed), frame: frames[frames.length >> 1]!, slowest: frames.at(-1)!, books: count(), left: left() }
  })
  console.log(`2,000 books in ${test.info().project.name}:`, Object.entries(measured).map(([name, value]) => `${name} ${Math.round(value)}`).join(', '))
  expect(measured.books).toBe(2_000)
  expect(measured.left).toBeLessThan(6)
  expect(measured.open).toBeLessThan(1_000)
  expect(measured.search).toBeLessThan(300)
  expect(measured.frame).toBeLessThan(50)
})
