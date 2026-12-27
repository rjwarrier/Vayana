import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { FakeGitHub } from '../fake-github.ts'
import { recognized, recognizedPage } from '../ocr.ts'
import { epub, pdf } from './books.ts'
import { openLibrary, passphrase, publish, upload } from './connected.ts'

let fake: FakeGitHub
let port: string
test.beforeEach(async () => {
  fake = new FakeGitHub()
  port = new URL(await fake.start()).port
})
test.afterEach(() => fake.stop())

/** Opens the reader on a book of the library that Android left at [readingPercent]. */
async function read(context: BrowserContext, content: Buffer, more: object = {}, prepare?: (page: Page) => Promise<void>): Promise<Page> {
  await publish(fake, 'books', { books: [
    { syncId: 'b', title: 'A made-up PDF', format: 'PDF', createdAt: 1, lastReadAt: 5, fileAsset: await upload(fake, content), ...more },
  ] })
  const page = await openLibrary(context, port, false, prepare)
  await page.evaluate(() => { location.hash = '#/read/b' })
  return page
}
const foot = (page: Page) => page.locator('.foot p')
const ready = (page: Page) => expect(page.getByRole('button', { name: 'Contents' })).toBeEnabled()

interface Fixed extends HTMLElement { renderer: HTMLElement & { getContents(): { doc: Document }[] } }
/** The words of the page on the screen, and the colour of its top left corner. */
const drawn = (page: Page) => page.evaluate(() => {
  const view = document.querySelector('iframe')!.contentDocument!.querySelector('foliate-view') as Fixed | null
  const doc = view?.renderer?.getContents()[0]?.doc
  const canvas = doc?.querySelector('canvas')
  if (!doc || !canvas?.width) return null
  return { words: doc.querySelector('.textLayer, #text')?.textContent ?? '', color: [...canvas.getContext('2d')!.getImageData(2, 2, 1, 1).data.slice(0, 3)] }
})

test('a PDF of 300 pages opens at the saved page and only reads what it shows', async ({ context }) => {
  test.slow() // WebKit takes 20 seconds, and longer beside the other browsers
  const file = pdf(300, { padding: 100_000, outline: true })
  const page = await read(context, file, { lastLocator: 'epubcfi(/6/300)', readingPercent: 0.5 }, async page => {
    await page.addInitScript(() => {
      const all = top as unknown as { bytesRead: number }
      if (window === top) all.bytesRead = 0
      const { arrayBuffer } = Blob.prototype
      Blob.prototype.arrayBuffer = function () {
        if (window !== top) all.bytesRead += this.size
        return arrayBuffer.call(this)
      }
    })
  })
  await ready(page)
  await expect(foot(page)).toContainText('of 300')
  await expect.poll(async () => (await drawn(page))?.words).toMatch(/Page number 1(49|50|51) of the sample/)
  const bytes = await page.evaluate(() => (window as unknown as { bytesRead: number }).bytesRead)
  console.log(`PDF of ${Math.round(file.length / 1e6)} MB in ${test.info().project.name}: read ${(bytes / 1e6).toFixed(1)} MB`)
  expect(bytes).toBeGreaterThan(0)
  expect(bytes).toBeLessThan(file.length / 3)

  const before = await foot(page).textContent()
  await page.keyboard.press('ArrowRight')
  await expect(foot(page)).not.toHaveText(before!)
  await page.getByRole('button', { name: 'Contents' }).click()
  await page.getByRole('button', { name: 'Halfway' }).click()
  await expect.poll(async () => (await drawn(page))?.words).toContain('Page number 151 of')
  await page.getByRole('button', { name: 'Search' }).click()
  await page.getByLabel('Search in this book').fill('number 7 of')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: /Page number 7 of the sample/ }).click()
  await expect(foot(page)).toContainText('Page 7 of 300')
})

test('PDF pages take the colours of the theme, and fit the width', async ({ context }) => {
  const page = await read(context, pdf(5))
  await ready(page)
  await expect.poll(async () => (await drawn(page))?.color).toEqual([247, 241, 230]) // Paper
  await page.getByRole('button', { name: 'Appearance' }).click()
  await expect(page.getByLabel('Text size')).toHaveCount(0)
  await page.getByLabel('Theme').selectOption('Dark')
  await expect.poll(async () => (await drawn(page))?.color).toEqual([17, 24, 39])
  await page.getByLabel('Fit the page to the width').check()
  await page.getByRole('button', { name: 'Close', exact: true }).click()

  // The page is now taller than the screen: the wheel moves down it first, then turns.
  const pane = () => page.evaluate(() => {
    const { renderer } = document.querySelector('iframe')!.contentDocument!.querySelector('foliate-view') as Fixed
    return { at: renderer.scrollTop, end: renderer.scrollHeight - renderer.clientHeight }
  })
  await expect.poll(async () => (await pane()).end).toBeGreaterThan(100)
  const { x, y, width, height } = (await page.locator('iframe').boundingBox())!
  await page.mouse.move(x + width / 2, y + height / 2)
  await page.mouse.wheel(0, 60)
  await expect.poll(async () => (await pane()).at).toBeGreaterThan(20)
  await expect(foot(page)).toContainText('Page 1 of 5')
  for (let turn = 0; turn < 20 && !(await foot(page).textContent())!.includes('Page 2'); turn++) {
    await page.mouse.wheel(0, 400)
    await page.waitForTimeout(250)
  }
  await expect(foot(page)).toContainText('Page 2 of 5')
})

test('the wheel and swiping turn the pages of a PDF', async ({ context }) => {
  const page = await read(context, pdf(5))
  await ready(page)
  const swipe = (from: number, to: number) => page.evaluate(([from, to]) => {
    const view = document.querySelector('iframe')!.contentDocument!.querySelector('foliate-view') as Fixed
    const { doc } = view.renderer.getContents()[0]!
    // Not every desktop browser can make a real touch event.
    const send = (type: string, screenX: number) => {
      const touch = { screenX, screenY: 300, clientX: screenX, clientY: 300, target: doc.body }
      doc.body.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
        touches: type === 'touchend' ? [] : [touch], targetTouches: type === 'touchend' ? [] : [touch], changedTouches: [touch] }))
    }
    send('touchstart', from!)
    send('touchmove', to!)
    send('touchend', to!)
  }, [from, to])
  await expect(foot(page)).toContainText('Page 1 of 5')
  const shape = await page.evaluate(() => {
    const view = document.querySelector('iframe')!.contentDocument!.querySelector('foliate-view') as Fixed
    const { width, height } = view.renderer.getContents()[0]!.doc.defaultView!.frameElement!.getBoundingClientRect()
    return height / width
  })
  expect(shape).toBeCloseTo(792 / 612, 2) // the engine's page sets its size with a script our policy must allow
  // A trackpad sends many wheel events for one movement.
  const { x, y } = (await page.locator('iframe').boundingBox())!
  await page.mouse.move(x + 50, y + 50)
  await Promise.all(Array.from({ length: 6 }, () => page.mouse.wheel(0, 40)))
  await page.waitForTimeout(500)
  await expect(foot(page)).toContainText('Page 2 of 5')
  await page.keyboard.press('PageUp')
  await expect(foot(page)).toContainText('Page 1 of 5')

  await swipe(400, 200)
  await expect(foot(page)).toContainText('Page 2 of 5')
  await page.waitForTimeout(500)
  await swipe(200, 400)
  await expect(foot(page)).toContainText('Page 1 of 5')
})

test('a protected PDF asks for its password', async ({ context }) => {
  const page = await read(context, pdf(3, { password: 'letmein' }))
  const field = page.getByLabel('Password', { exact: true })
  await expect(field).toBeFocused()
  await field.fill('wrong')
  await page.getByRole('button', { name: 'Open', exact: true }).click()
  await expect(page.getByRole('alert').getByText('That password is not right.')).toBeVisible()
  await field.fill('letmein')
  await page.keyboard.press('Enter')
  await ready(page)
  await expect.poll(async () => (await drawn(page))?.words).toContain('Page number 1 of the sample')
  // It is not kept anywhere.
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain('letmein')

  await page.keyboard.press('Escape')
  await expect(page.locator('iframe')).toHaveCount(0)
  await page.evaluate(() => { location.hash = '#/read/b' })
  await expect(field).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.locator('iframe')).toHaveCount(0)
})

test('the PDF code is only loaded for a PDF', async ({ context }) => {
  const chapter = '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body><p>Words</p></body></html>'
  const loaded: string[] = []
  const page = await read(context, epub(['one.xhtml'], { 'one.xhtml': chapter }), { format: 'EPUB' }, async page => {
    page.on('request', request => loaded.push(request.url()))
  })
  await ready(page)
  await page.waitForTimeout(500)
  expect(loaded.some(url => url.endsWith('paginator.js'))).toBe(true)
  expect(loaded.filter(url => url.includes('pdf'))).toEqual([])
})

test('the words Android recognised on scanned pages can be searched', async ({ context }) => {
  const file = pdf(3, { scanned: true })
  const asset = await upload(fake, file)
  const { pointer, path, envelope } = await recognized(asset.sha256, { 0: recognizedPage('Hello', 'reader'), 2: recognizedPage('Last', 'words') }, passphrase)
  fake.files.set(`vayana/recognized-text/${asset.sha256}.json`, pointer)
  fake.files.set(path, envelope)
  const asked: string[] = []
  const page = await read(context, file, { fileHash: asset.sha256, fileAsset: asset }, async page => {
    page.on('request', request => asked.push(new URL(request.url()).pathname))
  })
  await ready(page)
  await expect.poll(async () => (await drawn(page))?.words, { timeout: 15_000 }).toContain('Hello reader')
  await page.getByRole('button', { name: 'Search' }).click()
  await page.getByLabel('Search in this book').fill('last words')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: /Last words/ }).click()
  await expect(foot(page)).toContainText('Page 3 of 3')
  expect(asked.filter(path => path.startsWith('/ocr/'))).toEqual([])
})

test('a scanned book opens when its recognised text is damaged, and the search says so', async ({ context }) => {
  const file = pdf(2, { scanned: true })
  const asset = await upload(fake, file)
  fake.files.set(`vayana/recognized-text/${asset.sha256}.json`, Buffer.from('{}'))
  const page = await read(context, file, { fileHash: asset.sha256, fileAsset: asset })
  await ready(page)
  await page.getByRole('button', { name: 'Search' }).click()
  await expect(page.getByText('scanned pages are not searched')).toBeVisible()
})
