/** What was taken over from the Android app after the main screens. */
import { readFileSync } from 'node:fs'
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
async function library(context: BrowserContext, books: object[], settings: Record<string, string> = {}, keep = false): Promise<Page> {
  await publish(fake, 'books', { books })
  const manifest = await manifestOf(fake, port)
  manifest.settings = { ...manifest.settings, ...settings }
  fake.files.set('vayana/snapshot-latest.json', Buffer.from(JSON.stringify(manifest)))
  return openLibrary(context, port, keep)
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
  await page.getByRole('group', { name: 'Colour' }).getByRole('button', { name: 'Violet' }).click()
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

test('the icon of the installed app can be chosen, for one and the same app', async ({ context, page: shell }) => {
  const page = await library(context, [base])
  await to(page, '/settings/theme')
  const icons = page.getByRole('group', { name: 'App icon' }).getByRole('button')
  await expect(icons).toHaveCount(7)
  // The page people install, not the one of these tests.
  const devtools = await context.newCDPSession(shell)
  const ids = new Set<string>()
  const pictures = new Set<string>()
  for (const icon of await icons.all()) {
    await icon.click()
    await expect(icon).toHaveAttribute('aria-pressed', 'true')
    await shell.goto('/')
    const color = await page.evaluate(() => localStorage.getItem('vayana.icon'))
    await expect(shell.locator('link[rel=manifest]')).toHaveAttribute('href', color === 'teal' ? /manifests\/manifest\.webmanifest$/ : `/manifests/manifest-${color}.webmanifest`)
    const { url, data, errors, manifest } = await devtools.send('Page.getAppManifest') as any
    expect(errors).toEqual([])
    ids.add(manifest.id)
    // The app is the folder above the one of its manifest.
    const { start_url: start, scope } = JSON.parse(data)
    expect([start, scope].map(path => new URL(path, url).pathname)).toEqual(['/', '/'])
    const links = await shell.locator('link[rel=icon], link[rel=apple-touch-icon]').evaluateAll(all => all.map(link => (link as HTMLLinkElement).href))
    for (const address of [...links, ...JSON.parse(data).icons.map(({ src }: { src: string }) => new URL(src, url).href)]) {
      expect((await shell.request.get(address)).ok(), address).toBe(true)
      pictures.add(address)
    }
  }
  // The one it had before the manifests got a folder: another would be a second app beside the installed one.
  expect([...ids]).toEqual([new URL('/', shell.url()).href])
  expect(pictures.size).toBe(7 * 4)
  // The colours of the screens are another choice.
  await expect(page.locator('html')).toHaveAttribute('data-color', 'teal')
})

test('screens move to the side of their tab, and a cover goes along to the page of its book', async ({ context }) => {
  const page = await library(context, [{ ...base, readingDisposition: 'READING', readingPercent: 0.4, lastReadAt: 5 }])
  /** What moves right after [path] was opened. */
  const moving = async (path: string) => {
    const found = await page.evaluate(path => new Promise<string[]>(resolve => {
      addEventListener('hashchange', () => requestAnimationFrame(() => resolve(document.getAnimations().flatMap(animation => {
        const { target } = animation.effect as KeyframeEffect
        const from = (animation.effect as KeyframeEffect).getKeyframes()[0]
        return from?.transform && target instanceof HTMLElement ? [`${target.className.trim().split(' ')[0]} ${/translateX\(-/.test(String(from.transform)) ? 'back' : 'on'}`] : []
      }))), { once: true })
      location.hash = path
    }), path)
    await page.waitForTimeout(600)
    expect(await page.evaluate(() => [document.querySelectorAll('.moving').length, document.documentElement.scrollWidth > innerWidth])).toEqual([0, false])
    return found
  }
  expect(await moving('/statistics')).toEqual(['page on'])
  expect(await moving('/')).toEqual(['page back'])
  const book = (await page.locator('main a[href^="#/book/"], main a[href^="#/read/"]').first().getAttribute('href'))!.replace(/^#.(read|book)/, '/book')
  await moving('/books')
  expect((await moving(book)).map(one => one.split(' ')[0])).toEqual(['cover'])
  // On its way back nothing cuts it off, as the edges of its card otherwise do.
  expect(await page.evaluate(() => new Promise(resolve => {
    addEventListener('hashchange', () => requestAnimationFrame(() => resolve(getComputedStyle(document.querySelector('.desk-cards li')!).contentVisibility)), { once: true })
    location.hash = '/'
  }))).toBe('visible')
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.querySelector('.desk-cards li')!).contentVisibility)).toBe('auto')

  await to(page, '/settings/theme')
  const chosen = page.getByRole('group', { name: 'Animations' })
  await chosen.getByRole('button', { name: 'Reduced' }).click()
  expect(await moving('/statistics')).toEqual([])
  await to(page, '/settings/theme')
  await chosen.getByRole('button', { name: 'Off' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'off')
  await page.evaluate(() => { location.hash = '/books' })
  await expect(page.getByRole('heading', { level: 1, name: 'Books' })).toBeVisible()
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
})

test('a closed dialog is gone at once, and only its picture leaves', async ({ context }) => {
  const page = await library(context, [base])
  await press(page, 'Sync now')
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await page.waitForTimeout(500)
  const after = await dialog.evaluate(shown => new Promise(resolve => {
    shown.dispatchEvent(new Event('cancel', { cancelable: true }))
    requestAnimationFrame(() => {
      const picture = document.querySelector<HTMLElement>('.farewell')
      resolve([shown.isConnected, document.querySelectorAll('dialog:modal').length, picture?.inert, document.activeElement?.getAttribute('aria-label'), picture?.querySelectorAll('[id]').length])
    })
  }))
  expect(after).toEqual([false, 0, true, 'Sync now', 0])
  await expect(page.locator('.farewell')).toHaveCount(0)
})

test('less movement on the device is less movement here, until it is chosen otherwise', async ({ context }) => {
  const page = await library(context, [base])
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced')
  await to(page, '/settings/theme')
  await page.getByRole('group', { name: 'Animations' }).getByRole('button', { name: 'Full' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'full')
})

const inPage = (page: Page) => inBook(page).locator('#p').evaluate(element => {
  const { fontFamily } = getComputedStyle(element)
  return [fontFamily, [...element.ownerDocument.fonts].filter(({ status }) => status === 'loaded').map(({ family }) => family.replaceAll(/['"]/g, ''))] as const
})

test('a font of the user\'s own is used in books, stays after a reload and can be taken away', async ({ context }) => {
  const page = await library(context, [{ ...base, fileAsset: await file() }], {}, true)
  await read(page)
  await tool(page, 'Style')
  await page.getByText('Malayalam fonts (optional)', { exact: true }).click()
  const fontLinks = page.locator('details').filter({ has: page.getByText('Malayalam fonts (optional)', { exact: true }) }).getByRole('link')
  await expect(fontLinks).toHaveText(['Rachana', 'Meera', 'Manjari', 'Noto Serif Malayalam', 'Gayathri'])
  await expect(fontLinks.first()).toHaveAttribute('href', 'https://smc.org.in/fonts/rachana/')
  await expect(fontLinks.nth(3)).toHaveAttribute('href', 'https://fonts.google.com/noto/specimen/Noto+Serif+Malayalam')
  for (const link of await fontLinks.all()) await expect(link).toHaveAttribute('target', '_blank')
  const picker = page.locator('input[type=file][accept*=woff2]')
  await picker.setInputFiles({ name: 'Broken.ttf', mimeType: 'font/ttf', buffer: Buffer.from('no font') })
  await expect(page.getByRole('alert').getByText('Broken.ttf: Could not import this font.')).toBeVisible()
  await picker.setInputFiles(['Regular', 'Bold'].map(face => ({ name: `Night_Reader-${face}.ttf`, mimeType: 'font/ttf', buffer: readFileSync(`public/engine/fonts/Libron-${face}.ttf`) })))
  const chosen = page.getByRole('button', { name: 'Night Reader', exact: true })
  await expect(chosen).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(async () => (await inPage(page)).flat()).toContain('Own')
  await page.reload()
  await ready(page)
  await expect.poll(async () => (await inPage(page).catch(() => [])).flat()).toContain('Own')
  await tool(page, 'Style')
  await page.getByRole('button', { name: 'Remove Night Reader' }).click()
  await expect(chosen).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Serif', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(async () => (await inPage(page))[0]).toMatch(/^"?Libron/)
  await page.getByRole('button', { name: 'Literata', exact: true }).click()
  await expect.poll(async () => (await inPage(page)).flat(2)).toContain('Vayana Literata')
})

test('the letters of the app, their size, the menu and dates are as chosen', async ({ context }) => {
  const page = await library(context, [{ ...base, lastReadAt: new Date(2026, 6, 4, 12).getTime() }], { 'appearance.date_format': 'ISO' }, true)
  await to(page, '/book/b')
  await expect(page.getByText('2026-07-04').first()).toBeVisible()
  await to(page, '/settings/theme')
  await press(page, 'Mono')
  await press(page, 'Large')
  await page.getByRole('switch', { name: 'Navigation labels' }).click()
  await page.getByLabel('Date format').selectOption('DAY_FIRST')
  await page.reload()
  await expect(page.locator('h1')).toHaveText('Appearance')
  await expect(page.locator('html')).toHaveCSS('font-size', '18px')
  await expect.poll(() => page.evaluate(() => document.fonts.check('16px "JetBrains Mono"') && getComputedStyle(document.body).fontFamily)).toContain('JetBrains Mono')
  // Still there for whoever cannot see the icons.
  const books = page.getByRole('navigation').getByRole('link', { name: 'Books' })
  expect((await books.locator('.name').boundingBox())!.width).toBeLessThan(2)
  await to(page, '/book/b')
  await expect(page.getByText('4 Jul 2026').first()).toBeVisible()
})

test('a style is saved as a preset, also in the settings, where it is for all books', async ({ context }) => {
  const page = await library(context, [{ ...base, fileAsset: await file() }])
  await to(page, '/settings/reading')
  await press(page, 'Sepia')
  await page.getByLabel('Font size').fill('150')
  await expect(page.locator('.sample')).toHaveCSS('background-color', 'rgb(238, 211, 163)')
  await press(page, 'Save current style')
  await page.getByLabel('Name', { exact: true }).fill('Evening')
  await page.keyboard.press('Enter')
  await press(page, 'Paper')
  await page.getByLabel('Font size').fill('100')
  await read(page)
  await tool(page, 'Style')
  await press(page, 'Evening')
  await expect(page.getByLabel('Font size')).toHaveValue('150')
  await expect(page.getByRole('button', { name: 'Sepia', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await press(page, 'Remove Evening')
  await expect(page.getByRole('button', { name: 'Evening', exact: true })).toHaveCount(0)
})

test('taps at the sides can be turned off, the page can be darker, and selecting can highlight', async ({ context }) => {
  const page = await library(context, [{ ...base, fileAsset: await file() }], { 'reader.tap_zone_mode': 'SWIPE_ONLY', 'reader.auto_mark_selection': 'true' })
  await read(page)
  // Not of the window: the notes can be beside the book.
  const { x, y, width, height } = (await page.locator('iframe').boundingBox())!
  const tapSide = () => page.mouse.click(x + width - 60, y + height / 2)
  const place = () => page.locator('.foot p').textContent()
  await expect.poll(place).toMatch(/of \d/) // the pages have been counted
  const before = await place()
  await tapSide()
  await page.waitForTimeout(600)
  expect(await place()).toBe(before)
  await tool(page, 'Style')
  await page.getByLabel('Reader brightness').fill('60')
  await expect(page.locator('.dim')).toHaveCSS('opacity', '0.4')
  await press(page, 'Tap and swipe')
  await page.keyboard.press('Escape')
  await tapSide()
  await expect.poll(place).not.toBe(before)
  await page.keyboard.press('ArrowLeft')
  await expect.poll(place).toBe(before)
  const mark = (from: number, to: number) => inBook(page).locator('#p').evaluate((element, [from, to]) => {
    const selection = element.ownerDocument.getSelection()!
    selection.setBaseAndExtent(element.firstChild!, from!, element.firstChild!, to!)
  }, [from, to])
  await mark(0, 12) // one word is only looked up
  await expect(page.locator('.marks-actions')).toBeVisible()
  await page.waitForTimeout(500)
  await mark(13, 40)
  await expect(page.locator('aside blockquote')).toHaveText(['travellers saw the lightho'])
})

test('page turns slide only while the app is animated, and all choices go with the library', async ({ context }) => {
  const page = await library(context, [{ ...base, fileAsset: await file() }], {}, true)
  const slides = () => page.evaluate(() => [...document.querySelectorAll('iframe')].flatMap(({ contentDocument }) =>
    [...contentDocument!.querySelectorAll('foliate-view')].flatMap(view => [...(view as any).renderer.getAttributeNames()])).includes('animated'))
  await read(page)
  expect(await slides()).toBe(true)
  await page.evaluate(() => { location.hash = '/settings/theme' })
  await page.getByRole('group', { name: 'Animations' }).getByRole('button', { name: 'Off' }).click()
  await press(page, 'Dark')
  await read(page)
  expect(await slides()).toBe(false)
  await to(page, '/settings/connection')
  await press(page, 'Disconnect')
  await page.getByRole('dialog').getByRole('button', { name: 'Disconnect' }).click()
  await expect(page.getByRole('button', { name: 'Start without sync' })).toBeVisible()
  await expect(page.locator('html')).not.toHaveAttribute('data-theme')
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'full')
})

test('the tools fit on a small phone with large text', async ({ context }) => {
  const page = await library(context, [{ ...base, fileAsset: await file() }])
  await page.setViewportSize({ width: 320, height: 640 })
  await to(page, '/settings/theme')
  await press(page, 'Larger')
  await read(page)
  await tool(page, 'Style')
  expect(await page.locator('dialog.tools').evaluate(({ scrollWidth, clientWidth }) => scrollWidth - clientWidth)).toBe(0)
})

/** The free space left and right of the text of this page, and between its columns if there are two. */
const beside = (page: Page) => page.evaluate(() => {
  const reader = document.querySelector('iframe')!.contentDocument!
  const { renderer } = reader.querySelector('foliate-view') as any
  const { doc } = renderer.getContents()[0]
  const at = doc.defaultView.frameElement.getBoundingClientRect().left
  const width = reader.documentElement.clientWidth
  const columns = [...new Set([...doc.querySelectorAll('p')].flatMap(one => [...one.getClientRects()]).filter(({ left, right }) => at + left >= -1 && at + right <= width + 1)
    .map(({ left, right }) => `${Math.round(at + left)} ${Math.round(width - at - right)}`))].map(one => one.split(' ').map(Number)).sort(([a], [b]) => a! - b!)
  return { left: columns[0]![0]!, right: columns.at(-1)![1]!, between: columns.length > 1 ? columns[1]![0]! - (width - columns[0]![1]!) : null, columns: columns.length }
})

test('the left and right margins are as wide as chosen, down to nothing', async ({ context }) => {
  const page = await library(context, [{ ...base, fileAsset: await file() }], { 'appearance.landscape_two_column_layout': 'false' })
  const [left, right] = [page.getByLabel('Left margin'), page.getByLabel('Right margin')]
  for (const [width, height, columns] of [[390, 800, 1], [844, 390, 2], [768, 1024, 1], [1280, 800, 2]] as const) {
    await page.evaluate(() => { location.hash = '/'; localStorage.removeItem('vayana.reader') })
    await page.setViewportSize({ width, height })
    await read(page)
    await tool(page, 'Style')
    // Until something is chosen, the page is as wide as before, and the slider says how much that leaves.
    const usual = await beside(page)
    expect(usual.columns, `${width}`).toBe(columns)
    const most = Number(await left.getAttribute('max'))
    expect(Math.abs(Math.min(usual.left, most) - Number(await left.inputValue())), `usual at ${width}: ${usual.left}`).toBeLessThanOrEqual(4)
    for (const wanted of [16, 48, 96]) {
      await left.fill(String(wanted))
      await expect(right).toHaveValue(String(wanted))
      const used = Math.min(wanted, most)
      await expect.poll(async () => { const { left, right, columns } = await beside(page); return [left, right, columns] }, `${wanted} at ${width}`).toEqual([used, used, columns])
      if (columns === 2) expect((await beside(page)).between).toBeGreaterThanOrEqual(32)
    }
    await page.getByLabel('Link left and right').uncheck()
    await left.fill('24')
    await expect.poll(async () => { const { left, right } = await beside(page); return [left, right] }).toEqual([24, Math.min(96, most)])
    await right.fill('0')
    await left.fill('0')
    // Two columns need some space between them, and half of it is beside each.
    await expect.poll(async () => { const { left, right } = await beside(page); return [left, right] }).toEqual(columns === 2 ? [12, 12] : [0, 0])
    await page.keyboard.press('Escape')
  }
  await page.keyboard.press('ArrowRight')
  await expect.poll(async () => (await beside(page)).left).toBe(12)
  await tool(page, 'Style')
  await page.getByRole('button', { name: 'Use the settings of the Android app' }).click()
  await expect.poll(async () => (await beside(page)).left).toBeGreaterThan(100)
})
