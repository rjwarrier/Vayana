import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { FakeGitHub } from '../fake-github.ts'
import { epub } from './books.ts'
import { openLibrary, publish, upload, ready, tool } from './connected.ts'

let fake: FakeGitHub
let port: string
test.beforeEach(async () => {
  fake = new FakeGitHub()
  port = new URL(await fake.start()).port
})
test.afterEach(() => fake.stop())

const chapter = (name: string, extra = '') => `<?xml version="1.0"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>${name}</title></head><body><script>0</script>${
  Array.from({ length: 60 }, (_, index) => `<p>${name} paragraph ${index + 1}, with enough words after it to fill more than a line of the page on any screen.</p>`).join('')
}${extra}</body></html>`
const book = epub(['one.xhtml', 'two.xhtml', 'three.xhtml'], {
  'one.xhtml': chapter('First'),
  'two.xhtml': chapter('Second'),
  'three.xhtml': `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>x</title></head><body>
    <p>A claim<a id="ref" epub:type="noteref" href="#n1">1</a> and <a id="out" href="https://example.invalid/page">a site</a>.</p>
    <aside id="n1"><p>The source of the claim.</p></aside></body></html>`,
  'nav.xhtml': `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol>
    <li><a href="one.xhtml">Chapter one</a></li><li><a href="two.xhtml">Chapter two</a></li><li><a href="three.xhtml">Last chapter</a></li></ol></nav></body></html>`,
})
// Counted by hand in the file as Android has it: the script is the first element of <body>, paragraph 40 the 41st.
const Paragraph = '/6/4!/4/82'

/** Opens the book page of a book that Android left at [locator]. */
async function openBook(context: BrowserContext, more: object = {}, prepare?: (page: Page) => Promise<void>): Promise<Page> {
  await publish(fake, 'books', { books: [{
    syncId: 'b', fileHash: 'hash-b', title: 'A made-up book', author: 'Nobody', format: 'EPUB', createdAt: 1, lastReadAt: 5, fileAsset: await upload(fake, book), ...more,
  }] })
  const page = await openLibrary(context, port, true, prepare)
  await page.evaluate(() => { location.hash = '#/book/b' })
  await page.getByRole('link', { name: 'Read', exact: true }).click()
  await ready(page)
  return page
}
const bar = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
const where = (page: Page) => page.locator('.foot p').textContent()

/** The text of the section that can be seen. */
const visible = (page: Page) => page.evaluate(() => {
  const reader = document.querySelector('iframe')!
  const view = reader.contentDocument!.querySelector('foliate-view') as unknown as { renderer: { getContents(): { doc: Document }[] } }
  return view.renderer.getContents().flatMap(({ doc }) => {
    const left = doc.defaultView!.frameElement!.getBoundingClientRect().left
    return [...doc.querySelectorAll('p')].filter(paragraph => [...paragraph.getClientRects()]
      .some(({ x, width }) => left + x + width > 0 && left + x < reader.clientWidth)).map(paragraph => paragraph.textContent!)
  }).join('\n')
})

test('opens at the place Android saved, and keeps the place read here', async ({ context }) => {
  const page = await openBook(context, { lastLocator: `epubcfi(${Paragraph}/1:0)`, readingPercent: 0.4, totalReadingSeconds: 900 })
  await expect.poll(() => visible(page)).toContain('Second paragraph 40,')
  await expect(page.locator('.foot p')).toContainText('Chapter two')
  // Only looking is not reading: Android may still move the place.
  await expect(page.locator('.sync-link')).toHaveAttribute('aria-label', /Sync now$/)

  const before = await where(page)
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => where(page)).not.toBe(before)
  await page.keyboard.press('PageDown')
  await expect.poll(() => visible(page)).not.toContain('Second paragraph 40,')
  await page.waitForTimeout(600)
  const first = (await visible(page)).split('\n')[0]!
  fake.requests.length = 0
  await page.reload()
  await ready(page)
  await expect.poll(() => visible(page)).toContain(first)
  // The file was kept, still encrypted.
  expect(fake.requests.filter(request => request.includes('/assets/'))).toEqual([])
})

test('a highlight made on Android is on the same words, and opens its note', async ({ context }) => {
  await publish(fake, 'annotations', { annotations: [
    { syncId: 'h', bookSyncId: 'b', type: 'HIGHLIGHT', colorKey: 'green', locator: `epubcfi(${Paragraph},/1:7,/1:19)`,
      selectedText: 'paragraph 40', readerNote: 'Why forty?', chapterTitle: 'Chapter two', createdAt: 1, updatedAt: 1 },
    { syncId: 'm', bookSyncId: 'b', type: 'BOOKMARK', colorKey: 'yellow', locator: 'epubcfi(/6/2!/4/4/1:0)', chapterTitle: 'Chapter one', createdAt: 2, updatedAt: 2 },
  ] })
  const page = await openBook(context, { lastLocator: `epubcfi(${Paragraph}/1:0)`, readingPercent: 0.4 })
  /** Where the words are and where the mark is, on the screen. */
  const compare = () => page.evaluate(() => {
    const view = document.querySelector('iframe')!.contentDocument!.querySelector('foliate-view') as unknown as
      { renderer: { getContents(): { doc: Document; overlayer?: { element: SVGElement } }[] } }
    for (const { doc, overlayer } of view.renderer.getContents()) {
      const paragraph = [...doc.querySelectorAll('p')].find(({ textContent }) => textContent!.startsWith('Second paragraph 40,'))
      const mark = overlayer?.element.querySelector('g')
      if (!paragraph || !mark) continue
      const range = doc.createRange()
      range.setStart(paragraph.firstChild!, 7)
      range.setEnd(paragraph.firstChild!, 19)
      const frame = doc.defaultView!.frameElement!.getBoundingClientRect()
      const [words, drawn] = [range.getBoundingClientRect(), mark.getBoundingClientRect()]
      return { text: range.toString(), color: mark.style.fill, off: Math.max(
        Math.abs(words.left + frame.left - drawn.left), Math.abs(words.right + frame.left - drawn.right), Math.abs(words.top + frame.top - drawn.top)),
      x: drawn.left + drawn.width / 2, y: drawn.top + drawn.height / 2 }
    }
    return null
  })
  await expect.poll(async () => (await compare())?.text).toBe('paragraph 40')
  await page.waitForTimeout(400)
  const mark = (await compare())!
  expect(mark.off).toBeLessThan(3)
  expect(mark.color).toBe('rgb(123, 174, 127)')
  const frame = (await page.locator('iframe').boundingBox())!
  const shown = await visible(page)
  await page.mouse.click(frame.x + mark.x, frame.y + mark.y)
  await expect(page.getByRole('dialog').getByText('Why forty?')).toBeVisible()
  expect(await visible(page)).toBe(shown) // the tap did not also turn the page
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await tool(page, 'Notes')
  await page.getByRole('dialog').getByRole('listitem').filter({ hasText: 'Bookmark' }).getByRole('button', { name: 'Go to this place' }).click()
  await expect.poll(() => visible(page)).toContain('First paragraph 1,')
})

test('contents, search, footnotes and links', async ({ context }) => {
  const page = await openBook(context)
  await page.keyboard.press('t')
  await page.getByRole('button', { name: 'Chapter two' }).click()
  await expect.poll(() => visible(page)).toContain('Second paragraph 1,')
  await expect(page.locator('.foot p')).toContainText('Chapter two')

  await page.keyboard.press('/')
  await page.getByLabel('Search in this book').fill('second paragraph 57')
  await page.keyboard.press('Enter')
  await expect(page.getByText('1 result')).toBeVisible()
  await page.getByRole('dialog').getByRole('listitem').getByRole('button').click()
  await expect.poll(() => visible(page)).toContain('Second paragraph 57,')

  await tool(page, 'Contents')
  await page.getByRole('button', { name: 'Last chapter' }).click()
  const section = () => page.frames().find(frame => frame.url().startsWith('blob:'))!
  await expect.poll(() => visible(page)).toContain('A claim')
  // It is the last page too.
  await page.getByRole('dialog', { name: 'Book finished' }).getByRole('button', { name: 'Not yet' }).click()
  await section().locator('#ref').click()
  await expect(page.getByRole('dialog').getByText('The source of the claim.')).toBeVisible()
  await bar(page, 'Close')
  await section().locator('#out').click()
  const link = page.getByRole('link', { name: 'Open in a new tab' })
  await expect(page.getByText('https://example.invalid/page')).toBeVisible()
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  expect(context.pages()).toHaveLength(1)
})

test('taps, the wheel and keys pressed inside the page', async ({ context }) => {
  const page = await openBook(context)
  await expect.poll(() => visible(page)).toContain('First paragraph 1,')
  const { x, y, width, height } = (await page.locator('iframe').boundingBox())!
  const changes = async (work: () => Promise<void>) => {
    await page.waitForTimeout(500)
    const before = await visible(page)
    await work()
    await expect.poll(() => visible(page)).not.toBe(before)
  }
  await changes(() => page.mouse.click(x + width * 0.9, y + height / 2))
  await changes(() => page.keyboard.press('Space')) // the click left the focus in the page
  await changes(() => page.mouse.wheel(0, 100))
  await changes(() => page.keyboard.press('PageUp'))
  await changes(() => page.mouse.click(x + width * 0.1, y + height / 2))
  // The signs go by themselves. A click brings them back, and one more opens the tools. A click beside those closes them.
  await expect(page.locator('.reader')).toHaveClass(/bare/, { timeout: 10_000 })
  const middle = () => page.mouse.click(x + width / 2, y + height / 4)
  await middle()
  await expect(page.locator('.reader')).not.toHaveClass(/bare/)
  await middle()
  await expect(page.getByRole('dialog', { name: 'Style' })).toBeVisible()
  await middle()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await tool(page, 'Progress')
  await changes(() => page.getByRole('slider', { name: 'Place in the book' }).fill('500'))
  await expect.poll(() => visible(page)).toContain('Second')
  await tool(page, 'Back to where you were')
  await expect.poll(() => visible(page)).toContain('First')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { level: 1, name: 'A made-up book' })).toBeFocused()
  await expect(page.locator('iframe')).toHaveCount(0)
  // Back does not return to the reader.
  await page.goBack()
  await expect(page.getByRole('heading', { level: 1, name: 'Desk' })).toBeVisible()
})

test('starts with the settings from Android, and changes stay in this browser', async ({ context }) => {
  const manifest = JSON.parse(String(await (await fetch(`http://127.0.0.1:${port}/repos/reader/library/contents/vayana/snapshot-latest.json?ref=${fake.commit}`,
    { headers: { authorization: 'Bearer golden-token-not-real' } })).text()))
  manifest.settings = { 'reader.theme': 'SEPIA', 'reader.font_size_percent': '150', 'reader.font_family': 'SANS' }
  fake.files.set('vayana/snapshot-latest.json', Buffer.from(JSON.stringify(manifest)))
  const page = await openBook(context)
  const look = () => page.evaluate(() => {
    const view = document.querySelector('iframe')!.contentDocument!.querySelector('foliate-view') as unknown as
      { renderer: { getContents(): { doc: Document }[] } }
    const { fontSize, color, backgroundColor, fontFamily } = getComputedStyle(view.renderer.getContents()[0]!.doc.body)
    return [parseFloat(fontSize), color, backgroundColor, fontFamily.split(',')[0]]
  })
  await expect.poll(look).toEqual([24, 'rgb(43, 33, 21)', 'rgb(238, 211, 163)', 'sans-serif'])
  await tool(page, 'Style')
  await page.getByRole('button', { name: 'Dark' }).click()
  await page.getByLabel('Font size').fill('100')
  // The colours of the app follow the page, not the light mode of the device.
  await expect(page.getByRole('button', { name: 'Style', exact: true })).toHaveCSS('background-color', 'rgb(130, 213, 201)')
  await expect.poll(look).toEqual([16, 'rgb(248, 244, 236)', 'rgb(17, 24, 39)', 'sans-serif'])
  await page.getByRole('button', { name: 'Use the settings of the Android app' }).click()
  await expect.poll(look).toEqual([24, 'rgb(43, 33, 21)', 'rgb(238, 211, 163)', 'sans-serif'])
})

test('comes back with a recap, goes to a page, and keeps a style for one book', async ({ context }) => {
  await publish(fake, 'annotations', { annotations: [
    { syncId: 'h', bookSyncId: 'b', type: 'HIGHLIGHT', colorKey: 'green', locator: `epubcfi(${Paragraph},/1:7,/1:19)`, selectedText: 'paragraph 40', createdAt: 1, updatedAt: 1 },
  ] })
  const page = await openBook(context, { lastReadAt: Date.now() - 50 * 3_600_000, lastLocator: `epubcfi(${Paragraph}/1:0)`, readingPercent: 0.4 })
  await expect(page.locator('.recap')).toContainText('Last read 2 days ago')
  await expect(page.locator('.recap')).toContainText('You were in Chapter two')
  await expect(page.locator('.recap')).toContainText('“paragraph 40”')
  await page.locator('.recap').click()
  await expect(page.locator('.recap')).toHaveCount(0)

  // On a wide window the notes are beside the book, as on a tablet.
  await expect(page.getByRole('complementary', { name: 'Notes' })).toContainText('paragraph 40')
  await page.getByRole('button', { name: 'Hide notes panel' }).click()
  await expect(page.getByRole('complementary')).toHaveCount(0)

  await page.getByRole('button', { name: /^Page \d+ of/ }).press('Enter')
  await page.getByLabel('Page number').fill('1')
  await page.keyboard.press('Enter')
  await expect.poll(() => visible(page)).toContain('First paragraph 1,')
  await expect.poll(() => where(page)).toMatch(/^Page 1 of/)

  await tool(page, 'Style')
  await page.getByLabel('Left margin').fill('4')
  await expect(page.getByLabel('Right margin')).toHaveValue('4')
  await page.getByLabel('Custom style for this book').check()
  await page.getByLabel('Font size').fill('130')
  await page.getByLabel('Top margin').fill('80')
  await expect(page.getByLabel('Bottom margin')).toHaveValue('80') // linked, as on Android
  await page.getByLabel('Show footer').uncheck()
  const stored = (key: string) => page.evaluate(key => JSON.parse(localStorage.getItem(key)!), key)
  expect(await stored('vayana.reader')).toEqual({ notesOpen: false, left: 4, right: 4, top: 80, bottom: 80, showFooter: false })
  expect((await stored('vayana.reader.books')).b).toMatchObject({ own: true, fontSize: 130, left: 4, right: 4 })
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: /^Page \d+ of/ })).toHaveCount(0)
  await tool(page, 'Style')
  await page.getByLabel('Custom style for this book').uncheck()
  await expect(page.getByLabel('Font size')).toHaveValue('100')
})

test('a file that is missing, or is no book, says so', async ({ context }) => {
  await publish(fake, 'books', { books: [
    { syncId: 'gone', title: 'Gone', format: 'EPUB', createdAt: 1, fileAsset: await upload(fake, book) },
    { syncId: 'text', title: 'Text', format: 'EPUB', createdAt: 1, fileAsset: await upload(fake, Buffer.from('<FictionBook><script>1</script></FictionBook>')) },
    { syncId: 'mobi', title: 'Other', format: 'MOBI', createdAt: 1, fileAsset: await upload(fake, book) },
  ] })
  const page = await openLibrary(context, port)
  fake.intercept = (request, response) => {
    if (!request.url!.includes('/vayana/assets/') || !missing) return false
    response.writeHead(404).end('{}')
    return true
  }
  let missing = true
  await page.evaluate(() => { location.hash = '#/read/gone' })
  await expect(page.getByRole('alert')).not.toBeEmpty()
  missing = false
  await page.getByRole('button', { name: 'Try again' }).click()
  await ready(page)
  await page.evaluate(() => { location.hash = '#/read/text' })
  await expect(page.getByRole('alert')).toContainText('not an EPUB or a PDF')
  await page.evaluate(() => { location.hash = '#/read/mobi' })
  await expect(page.getByText('This kind of book cannot be opened')).toBeVisible()
})

test('one tap on the page brings a way back, also without the header', async ({ context }) => {
  const page = await openBook(context)
  await page.setViewportSize({ width: 390, height: 800 })
  const back = page.locator('.head').getByRole('button', { name: 'Back to the book page' })
  await tool(page, 'Style')
  await page.getByLabel('Show header').uncheck()
  await page.keyboard.press('Escape')
  await expect(page.locator('.head .sync-link')).toHaveCount(0)
  await expect(page.locator('.head')).toHaveClass(/gone/, { timeout: 10_000 })
  await page.mouse.click(195, 400)
  await expect(page.locator('.head')).not.toHaveClass(/gone/)
  await back.click()
  await expect(page.getByRole('heading', { level: 1, name: 'A made-up book' })).toBeVisible()
  await expect(page.locator('iframe')).toHaveCount(0)
})
