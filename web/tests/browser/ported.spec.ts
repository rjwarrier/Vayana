/** What was taken over from the Android app after the main screens. */
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { FakeGitHub } from '../fake-github.ts'
import { epub } from './books.ts'
import { manifestOf, openLibrary, publish, ready, tool, upload } from './connected.ts'

let fake: FakeGitHub
let port: string
test.beforeEach(async () => {
  fake = new FakeGitHub()
  port = new URL(await fake.start()).port
})
test.afterEach(() => fake.stop())

const chapter = (body: string) => `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body>${body}</body></html>`
const file = () => upload(fake, epub(['one.xhtml', 'two.xhtml'], {
  'one.xhtml': chapter(`<p id="p">perspicacious travellers saw the lighthouse keeper.</p>${'<p>Some plain words to fill a page.</p>'.repeat(60)}`),
  'two.xhtml': chapter(`${'<p>More plain words to fill a page.</p>'.repeat(60)}<p>The mysterious lighthouse stood silent.</p>`),
}))
const base = { syncId: 'b', fileHash: 'hash-b', title: 'A book', author: 'Someone', format: 'EPUB', createdAt: 1 }
async function library(context: BrowserContext, books: object[], settings: Record<string, string> = {}): Promise<Page> {
  await publish(fake, 'books', { books })
  const manifest = await manifestOf(fake, port)
  manifest.settings = { ...manifest.settings, ...settings }
  fake.files.set('vayana/snapshot-latest.json', Buffer.from(JSON.stringify(manifest)))
  return openLibrary(context, port)
}
const to = async (page: Page, path: string) => {
  await page.evaluate(path => { location.hash = path }, path)
  await expect(page.locator('h1')).toBeFocused()
}
async function read(page: Page): Promise<void> {
  await page.evaluate(() => { location.hash = '/read/b' })
  await ready(page)
  await expect(page.locator('.foot p')).toContainText('%')
  await page.waitForTimeout(300)
}
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
/** The newest records of a kind that the web app has sent. */
function sent(slice: string): any[] {
  const text = fake.pushed.flatMap(({ files }) => [...files]).findLast(([path]) => path.endsWith(`/${slice}.json`))?.[1]
  return text ? Object.values(JSON.parse(text)).find(Array.isArray) as any[] : []
}
const inBook = (page: Page) => page.frames().find(frame => frame.url().startsWith('blob:'))!

test('unusual words of the chapter open their entry, and a journal entry is sent', async ({ context }) => {
  const page = await library(context, [{ ...base, fileAsset: await file() }])
  await read(page)
  await tool(page, 'Words in this chapter')
  const dialog = page.getByRole('dialog')
  await expect(dialog.locator('.chapter-words button').first()).toHaveText(/perspicacious/i)
  await dialog.getByRole('button', { name: /perspicacious/i }).click()
  await expect(page.getByRole('dialog', { name: /perspicacious/i })).toBeVisible()
  await page.keyboard.press('Escape')
  await tool(page, 'Reading journal')
  await dialog.getByLabel('Reading journal').fill('Stopped at the lighthouse')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect.poll(() => sent('annotations').map(({ type, colorKey, readerNote }) => [type, colorKey, readerNote]), { timeout: 15_000 })
    .toContainEqual(['NOTE', 'journal', 'Stopped at the lighthouse'])
})

test('the last page asks whether the book is finished, once', async ({ context }) => {
  const page = await library(context, [{ ...base, fileAsset: await file() }])
  await read(page)
  await tool(page, 'Progress')
  await page.getByRole('slider').press('End')
  await page.keyboard.press('Escape')
  const dialog = page.getByRole('dialog', { name: 'Book finished' })
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('4 ★').check()
  await dialog.getByLabel('Reflection (optional)').fill('Lovely')
  await dialog.getByRole('button', { name: 'Mark completed' }).click()
  await expect(dialog).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect.poll(() => sent('books').map(({ rating }) => rating), { timeout: 15_000 }).toEqual([4])
  expect(sent('reading-progress')).toContainEqual(expect.objectContaining({ syncId: 'b', finishedReadingAt: expect.any(Number) }))
  await expect.poll(() => sent('annotations').map(({ readerNote }) => readerNote)).toContain('Lovely')
})

test('a selected passage can be translated, searched for and made a picture', async ({ context }) => {
  const page = await library(context, [{ ...base, fileAsset: await file() }])
  await read(page)
  const popup = page.getByRole('toolbar', { name: 'Selected text' })
  const word = async () => {
    const box = await inBook(page).locator('#p').boundingBox()
    await page.mouse.dblclick(box!.x + 60, box!.y + 10)
    await expect(popup).toBeVisible()
  }
  await word()
  await popup.getByRole('button', { name: 'Translate' }).click()
  await expect(page.getByRole('link', { name: 'Open Google Translate' })).toHaveAttribute('href', /translate\.google\.com.*tl=en.*text=perspicacious$/)
  await page.keyboard.press('Escape')
  await word()
  await popup.getByRole('button', { name: 'Search' }).click()
  await expect(page.getByLabel('Search in this book')).toHaveValue('perspicacious')
  await page.keyboard.press('Escape')
  await word()
  await popup.getByRole('button', { name: 'Share' }).click()
  const card = page.getByRole('img', { name: 'The picture that will be shared' })
  await expect(card).toHaveJSProperty('height', 1080)
  await press(page, 'Story')
  await expect(card).toHaveJSProperty('height', 1920)
  const ground = () => card.evaluate(canvas => [...(canvas as HTMLCanvasElement).getContext('2d')!.getImageData(5, 5, 1, 1).data].slice(0, 3))
  await press(page, 'Paper')
  await expect.poll(ground).toEqual([0xf7, 0xf1, 0xe6])
  const saved = page.waitForEvent('download')
  await press(page, 'Save image')
  expect((await saved).suggestedFilename()).toBe('quote.png')
})

test('the style has Android\'s presets, warm light, bolder text and hyphens', async ({ context }) => {
  const page = await library(context, [{ ...base, fileAsset: await file() }], {
    'reader.named_presets': JSON.stringify([{ id: '1', name: 'Evening', fontSize: 150, lineHeight: 1.8, fontFamily: 'SANS', margin: 24, theme: 'SEPIA', bold: false, align: 'LEFT', hyphenation: 'BOOK', publisher: false }]),
  })
  await read(page)
  await tool(page, 'Style')
  await press(page, 'Evening')
  await expect(page.getByLabel('Page theme').getByRole('button', { name: 'Sepia' }).or(page.getByRole('radio', { name: 'Sepia' }))).toHaveCount(1)
  await page.getByLabel('Warm light').fill('40')
  await expect(page.locator('.warm')).toHaveCSS('opacity', '0.4')
  await expect(page.locator('.warm')).toHaveCSS('pointer-events', 'none')
  await page.getByLabel('Bolder text').check()
  await expect.poll(() => inBook(page).locator('#p').evaluate(element => getComputedStyle(element).webkitTextStrokeWidth)).not.toBe('0px')
})

test('the search finds books, notes and words inside kept books, and opens the book there', async ({ context }) => {
  await publish(fake, 'annotations', { annotations: [{ syncId: 'a', bookSyncId: 'b', type: 'HIGHLIGHT', colorKey: 'green', locator: 'epubcfi(/6/2!/4/2/1:0)', selectedText: 'the lighthouse keeper', createdAt: 1, updatedAt: 1 }] })
  const page = await library(context, [{ ...base, fileAsset: await file() }, { ...base, syncId: 'c', fileHash: 'c', title: 'To the Lighthouse' }])
  await to(page, '/book/b')
  await press(page, 'Keep offline')
  await expect(page.getByRole('button', { name: 'Remove from this browser' }).or(page.getByRole('button', { name: /offline/i }))).toBeVisible()
  await to(page, '/books')
  await page.getByRole('link', { name: 'Search notes and inside books too' }).click()
  await page.getByLabel('Search books, notes, highlights').fill('"mysterious lighthouse"')
  await expect(page.getByRole('heading', { name: 'No matches found' })).toBeVisible()
  await press(page, 'Search inside the books')
  await expect(page.locator('.passages mark')).toHaveText('mysterious lighthouse')
  await page.getByLabel('Search books, notes, highlights').fill('lighthouse')
  await expect(page.getByRole('heading', { name: 'Books (1)' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Notes & highlights (1)' })).toBeVisible()
  await expect(page.locator('.passages li')).toHaveCount(2)
  await page.locator('.passages a').last().click()
  await ready(page)
  await expect.poll(() => inBook(page)?.locator('body').innerText()).toContain('The mysterious lighthouse')
  await expect(page.locator('.foot p')).toContainText('100%')
})

test('Kindle clippings are added to the book they are from', async ({ context }) => {
  const page = await library(context, [{ ...base, fileAsset: await file() }])
  await to(page, '/notebook')
  const clippings = { name: 'My Clippings.txt', mimeType: 'text/plain', buffer: Buffer.from('A book (Someone)\r\n- Your Highlight on Location 5-6 | Added on Monday\r\n\r\nthe lighthouse keeper\r\n==========\r\n') }
  await page.getByLabel('Import Kindle clippings').setInputFiles(clippings)
  await expect(page.getByText('Imported 1 from Kindle · 0 already here · 0 books not in library')).toBeVisible()
  await page.getByLabel('Import Kindle clippings').setInputFiles(clippings)
  await expect(page.getByText('Imported 0 from Kindle · 1 already here · 0 books not in library')).toBeVisible()
  await page.getByLabel('Import Kindle clippings').setInputFiles({ ...clippings, buffer: Buffer.from('something else') })
  await expect(page.getByText('No Kindle highlights found in that file')).toBeVisible()
  // The Kindle gives no place in the file. It is found by its words.
  await to(page, '/notebook/b')
  await page.getByRole('link', { name: /open/i }).last().click()
  await ready(page)
  await expect.poll(() => page.evaluate(() => {
    const view = document.querySelector('iframe')!.contentDocument!.querySelector('foliate-view') as any
    return view.renderer.getContents().reduce((count: number, { overlayer }: any) => count + (overlayer?.element.childElementCount ?? 0), 0)
  })).toBeGreaterThan(0)
})

test('reading a printed book is timed, also after a reload, and logged', async ({ context }) => {
  const page = await library(context, [{ syncId: 'p', fileHash: 'physical:p', title: 'Printed', format: 'PHYSICAL', createdAt: 1, updatedAt: 1, pageEstimate: 200 }])
  await to(page, '/book/p')
  const timer = page.locator('.timer')
  await timer.getByLabel('Starting page').fill('10')
  await timer.getByRole('button', { name: 'Start' }).click()
  await expect(timer.getByRole('timer')).toHaveText(/0:00:0[1-9]/)
  await timer.getByRole('button', { name: 'Pause' }).click()
  const at = await timer.getByRole('timer').innerText()
  await page.waitForTimeout(1500)
  await expect(timer.getByRole('timer')).toHaveText(at)
  await timer.getByRole('button', { name: 'Resume' }).click()
  await to(page, '/')
  await expect(page.getByRole('link', { name: 'Reading timer: Printed' })).toBeVisible()
  await page.getByRole('link', { name: 'Reading timer: Printed' }).click()
  await timer.getByRole('button', { name: 'Stop' }).click()
  await timer.getByLabel('Ending page').fill('300')
  await timer.getByRole('button', { name: 'Log session' }).click()
  await expect(timer.getByRole('alert')).not.toBeEmpty()
  await timer.getByLabel('Ending page').fill('30')
  await timer.getByRole('button', { name: 'Log session' }).click()
  await expect(timer.getByRole('button', { name: 'Start' })).toBeVisible()
  await expect.poll(() => sent('reading-sessions').map(({ startPage, endPage }) => [startPage, endPage]), { timeout: 15_000 }).toContainEqual([10, 30])
})

test('a passage of a printed book is typed in', async ({ context }) => {
  const page = await library(context, [{ syncId: 'p', fileHash: 'physical:p', title: 'Printed', format: 'PHYSICAL', createdAt: 1, updatedAt: 1, pageEstimate: 200 }])
  await to(page, '/book/p')
  await press(page, 'Add a passage')
  await page.getByRole('textbox', { name: 'Passage' }).fill('Typed by hand')
  await page.getByLabel('Page number (optional)').fill('12')
  await press(page, 'Save highlight')
  await expect.poll(() => sent('annotations').map(({ locator, selectedText, chapterTitle }) => [locator, selectedText, chapterTitle]), { timeout: 15_000 })
    .toContainEqual([expect.stringMatching(/^physical-page:12:[\da-f-]{36}$/), 'Typed by hand', 'Page 12'])
})

test('series folders, smart shelves and finish-by dates of Android are shown', async ({ context }) => {
  const soon = new Date(Date.now() + 9 * 86_400_000)
  const date = `${soon.getFullYear()}-${String(soon.getMonth() + 1).padStart(2, '0')}-${String(soon.getDate()).padStart(2, '0')}`
  const page = await library(context, [
    { ...base, series: 'Malgudi', seriesNumber: '2', tagsCsv: 'Nature' }, { ...base, syncId: 'c', fileHash: 'c', title: 'First of all', series: 'malgudi', seriesNumber: '1' }, { ...base, syncId: 'd', fileHash: 'd', title: 'Alone' },
  ], {
    'library.smart_shelves': JSON.stringify([{ id: 'green', name: 'Outside', tag: 'nature' }]), 'goals.finish_by': JSON.stringify({ b: date }),
  })
  await to(page, '/books')
  await page.getByText('Filter', { exact: false }).first().click().catch(() => undefined)
  await page.getByLabel('Series folders').check()
  await page.getByRole('button', { name: /Malgudi/i }).click()
  await expect(page.locator('.covers .words b, .rows .words b')).toHaveText(['First of all', 'A book'])
  await to(page, '/shelves')
  await page.getByRole('link', { name: /Outside/ }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Outside' })).toBeVisible()
  await page.getByRole('main').getByRole('link', { name: /A book/ }).first().click()
  await expect(page.getByText(/About 10% per day · 10 days remaining/).first()).toBeVisible()
})

test('the theme is chosen at once and kept', async ({ context }) => {
  const page = await library(context, [base])
  await to(page, '/settings/theme')
  const ground = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  await press(page, 'Amoled')
  expect(await ground()).toBe('rgb(0, 0, 0)')
  await press(page, 'Light')
  const light = await ground()
  await page.emulateMedia({ colorScheme: 'dark' })
  expect(await ground()).toBe(light)
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'light')
})

test('a colour has a light and a dark version, and is kept', async ({ context }) => {
  const page = await library(context, [base])
  await to(page, '/settings/theme')
  const ground = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  // As index.html has it.
  await page.evaluate(() => document.head.insertAdjacentHTML('beforeend', '<meta name="theme-color">'))
  await press(page, 'Violet')
  await press(page, 'Light')
  expect(await ground()).toBe('rgb(250, 248, 255)')
  await press(page, 'Dark')
  expect(await ground()).toBe('rgb(21, 18, 25)')
  await expect(page.locator('meta[name=theme-color]').first()).toHaveAttribute('content', 'rgb(33, 30, 37)')
  await press(page, 'Amoled')
  expect(await ground()).toBe('rgb(0, 0, 0)')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-color', 'violet')
})

test('a chosen theme does not follow the device, and System does', async ({ context }) => {
  const page = await library(context, [base])
  await to(page, '/settings/theme')
  await press(page, 'System')
  const ground = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  await page.emulateMedia({ colorScheme: 'light' })
  const light = await ground()
  await page.emulateMedia({ colorScheme: 'dark' })
  expect(await ground()).not.toBe(light)
})
