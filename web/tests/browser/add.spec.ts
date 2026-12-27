import { readFileSync } from 'node:fs'
import type { ServerResponse } from 'node:http'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { assetPath, decryptAsset, passphraseKey, type AssetReference } from '../../src/crypto/envelope.ts'
import { FakeGitHub } from '../fake-github.ts'
import { pdf, png, zip } from './books.ts'
import { openLibrary, passphrase, publish, upload } from './connected.ts'

let fake: FakeGitHub
let port: string
test.beforeEach(async () => {
  fake = new FakeGitHub()
  port = new URL(await fake.start()).port
})
test.afterEach(() => fake.stop())

const Soon = { timeout: 20_000 }
const alert = (tab: Page) => tab.locator('[role=alert] .alert')
const go = (tab: Page, page: string) => tab.evaluate(page => { location.hash = page }, page)
async function open(context: BrowserContext, books: object[] = [], page = '/add'): Promise<Page> {
  await publish(fake, 'books', { books })
  const tab = await openLibrary(context, port)
  await go(tab, page)
  return tab
}
const pick = (tab: Page, ...files: [name: string, buffer: Buffer][]) =>
  tab.getByLabel('EPUB or PDF files').setInputFiles(files.map(([name, buffer]) => ({ name, mimeType: '', buffer })))
/** The books that the web app has sent, as they are now. */
function sent(): any[] {
  const text = fake.pushed.flatMap(({ files }) => [...files]).findLast(([path]) => path.endsWith('/books.json'))?.[1]
  return text ? JSON.parse(text).books : []
}
const content = async (asset: AssetReference) =>
  Buffer.from(await decryptAsset(new Uint8Array(fake.files.get(assetPath(asset))!), asset, await passphraseKey(passphrase)))

const chapter = (words: string) => `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body><p>${words}</p></body></html>`
const cover = png(300, 450)
/** A book in a folder of its own, whose cover has a name that is written differently in the package document. */
const book = zip({
  mimetype: 'application/epub+zip',
  'META-INF/container.xml': '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
  'OEBPS/content.opf': `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">x</dc:identifier><dc:title>A made-up tale</dc:title><dc:creator>Ann Author</dc:creator><dc:subject>one; two, One</dc:subject><dc:language>en</dc:language></metadata><manifest><item id="c" href="my%20cover.png" media-type="image/png" properties="cover-image"/><item id="o" href="one.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="o"/></spine></package>`,
  'OEBPS/my cover.png': cover,
  'OEBPS/one.xhtml': chapter('A quiet morning.'),
})

test('EPUB details are those that Android finds', async ({ page }) => {
  await page.goto('/tests/browser/harness.html')
  const { epub: cases } = JSON.parse(readFileSync(new URL('../golden/details.json', import.meta.url), 'utf8'))
  for (const { name, path, opf, files, expected } of cases) {
    const { details, cover } = await page.evaluate(text => window.harness.epubDetails(text), opf)
    const { cover: image, tags, ...rest } = expected
    expect(details, name).toEqual({ ...Object.fromEntries(Object.entries(rest).map(([field, value]) => [field, value ?? ''])), tagsCsv: tags.join(',') })
    const found = path.slice(0, path.lastIndexOf('/') + 1) + cover
    expect(files.includes(found) ? found : null, name).toBe(image)
  }
})

test('adds an EPUB with corrected details, and it can be read at once', async ({ context }) => {
  const tab = await open(context)
  await pick(tab, ['tale.epub', book])
  await expect(tab.getByLabel('Title')).toHaveValue('A made-up tale')
  await expect(tab.getByLabel('Tags')).toHaveValue('one, two')
  await expect(tab.locator('.preview')).toBeVisible()
  await tab.getByLabel('Author').fill('Ann B. Author')
  await tab.getByRole('button', { name: 'Add to the library' }).click()
  await tab.getByRole('link', { name: 'A made-up tale' }).click(Soon)
  await expect(tab.getByRole('heading', { level: 1, name: 'A made-up tale' })).toBeVisible()
  await expect(tab.locator('.book > .cover img')).toBeVisible()
  await expect.poll(() => sent().length, Soon).toBe(1)
  // One commit, with everything in it.
  expect(fake.pushed.length).toBe(1)
  const [record] = sent()
  expect(record).toMatchObject({ title: 'A made-up tale', author: 'Ann B. Author', tagsCsv: 'one, two', format: 'EPUB', isDeleted: false })
  expect(record.syncId).toMatch(/^book-[\da-f-]{36}$/)
  expect(record.fileHash).toBe(record.fileAsset.sha256)
  expect(record.fileAsset.uploadedAt).toBe(record.createdAt)
  expect((await content(record.fileAsset)).equals(book)).toBe(true)
  expect((await content(record.coverAsset)).equals(cover)).toBe(true)
  await tab.getByRole('link', { name: 'Read', exact: true }).click()
  await expect(tab.getByRole('button', { name: 'Contents' })).toBeEnabled(Soon)
})

test('PDFs: the first page is the cover, and one with a password is named after its file', async ({ context }) => {
  test.setTimeout(60_000)
  const tab = await open(context)
  await pick(tab, ['A_scanned  book.pdf', pdf(3)], ['Locked.pdf', pdf(1, { password: 'made-up' })])
  await expect(tab.getByText('A_scanned  book.pdf. 1 more after this.')).toBeVisible()
  await expect(tab.getByLabel('Title')).toHaveValue('A scanned book', Soon)
  await expect(tab.locator('.preview')).toBeVisible()
  await tab.getByRole('button', { name: 'Add to the library' }).click()
  await expect(tab.getByLabel('Title')).toHaveValue('Locked', Soon)
  await expect(tab.locator('.preview')).toHaveCount(0)
  await tab.getByRole('button', { name: 'Add to the library' }).click()
  await expect(tab.getByRole('link', { name: 'Locked' })).toBeVisible(Soon)
  await expect.poll(() => sent().length, Soon).toBe(2)
  const [scan, locked] = sent()
  expect(locked.coverAsset).toBeUndefined()
  const image = await content(scan.coverAsset)
  expect([...image.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff])
  // White paper with something on it.
  const drawn = await tab.evaluate(async bytes => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)]))
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const context = canvas.getContext('2d')!
    context.drawImage(bitmap, 0, 0)
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
    return { width: canvas.width, corner: data[0], dark: data.some((value, index) => index % 4 === 0 && value < 80) }
  }, [...image])
  expect(drawn).toEqual({ width: 600, corner: 255, dark: true })
})

test('says why a file cannot be added, and finds one that is there already', async ({ context }) => {
  const tab = await open(context, [{ syncId: 'a', title: 'Here already', format: 'EPUB', createdAt: 1, updatedAt: 1, fileHash: (await upload(fake, book)).sha256 }])
  const skip = () => tab.getByRole('button', { name: 'Skip this file' }).click()
  await pick(tab, ['notes.txt', Buffer.from('Just words')], ['half.epub', book.subarray(0, 700)], ['no-book.epub', zip({ a: 'b' })],
    ['broken.pdf', Buffer.from('%PDF-1.4 nothing')], ['same.epub', book])
  await expect(alert(tab)).toHaveText('Only EPUB and PDF files can be added.')
  await skip()
  for (const name of ['half.epub', 'no-book.epub', 'broken.pdf']) {
    await expect(tab.getByText(name)).toBeVisible()
    await expect(alert(tab)).toHaveText('This file is damaged or incomplete, so it cannot be opened.', Soon)
    await skip()
  }
  await expect(tab.getByRole('link', { name: 'Here already' })).toBeVisible()
  await expect(tab.getByRole('button', { name: 'Add to the library' })).toHaveCount(0)
  await skip()
  // Dropped somewhere on the page.
  await tab.evaluate(() => {
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(new File(['words'], 'dropped.txt'))
    document.querySelector('h1')!.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }))
  })
  await expect(tab.getByText('dropped.txt')).toBeVisible()
  expect(fake.pushed).toEqual([])
})

test('cancelling, leaving or a failure changes nothing, and it works the next time', async ({ context }) => {
  const tab = await open(context)
  const add = () => tab.getByRole('button', { name: 'Add to the library' }).click()
  const uploads = () => fake.requests.filter(request => request.endsWith('/git/blobs')).length
  const held: ServerResponse[] = []
  fake.intercept = (request, response) => request.url!.endsWith('/git/blobs') && held.push(response) > 0
  await pick(tab, ['tale.epub', book])
  await add()
  await expect.poll(() => held.length, Soon).toBe(1)
  await expect(tab.getByRole('progressbar', { name: 'Uploading' })).toBeVisible()
  await tab.getByRole('button', { name: 'Cancel' }).click()
  await expect(tab.getByRole('button', { name: 'Add to the library' })).toBeEnabled()
  await expect(alert(tab)).toHaveCount(0)

  await add()
  await expect.poll(() => held.length, Soon).toBe(2)
  await go(tab, '/books')
  await go(tab, '/add')
  await expect(tab.getByLabel('EPUB or PDF files')).toBeVisible()

  // The first file arrives, the second does not.
  let failed = false
  fake.intercept = (request, response) => {
    if (failed || !request.url!.endsWith('/git/blobs') || fake.blobs.size === 0) return false
    failed = true
    request.resume()
    response.writeHead(502).end()
    return true
  }
  await pick(tab, ['tale.epub', book])
  await tab.getByLabel('Title').fill('Corrected')
  await add()
  await expect(alert(tab)).toHaveText('GitHub had a problem. Try again shortly.', Soon)
  expect(fake.pushed).toEqual([])
  await expect(tab.getByLabel('Title')).toHaveValue('Corrected')
  const before = uploads()
  await add()
  await expect(tab.getByRole('link', { name: 'Corrected' })).toBeVisible(Soon)
  await expect.poll(() => sent().length, Soon).toBe(1)
  expect(uploads()).toBe(before + 2)
})

test('changes a cover, also to an image that is far too large', async ({ context }) => {
  const tab = await open(context, [{ syncId: 'a', title: 'Plain', format: 'EPUB', createdAt: 1, updatedAt: 1, fileHash: 'h', future: 'kept' }], '/book/a')
  await tab.getByRole('button', { name: 'Change cover' }).click()
  const dialog = tab.getByRole('dialog')
  await dialog.getByLabel('Image').setInputFiles({ name: 'words.png', mimeType: 'image/png', buffer: Buffer.from('words') })
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog.getByRole('alert')).toContainText('cannot show this image')
  // Bytes behind the end of an image are not looked at.
  const large = Buffer.concat([png(2000, 3000), Buffer.alloc(6 * 1024 * 1024)])
  await dialog.getByLabel('Image').setInputFiles({ name: 'large.png', mimeType: 'image/png', buffer: large })
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0, Soon)
  await expect(tab.locator('.book > .cover img')).toBeVisible()
  await expect.poll(() => sent()[0]?.coverAsset, Soon).toBeTruthy()
  const [record] = sent()
  expect(record).toMatchObject({ title: 'Plain', future: 'kept' })
  const image = await content(record.coverAsset)
  expect([...image.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff])
  expect(await tab.evaluate(async bytes => (await createImageBitmap(new Blob([new Uint8Array(bytes)]))).height, [...image])).toBe(1600)
})

test('adds a borrowed book, and its last page finishes it', async ({ context }) => {
  const tab = await open(context, [], '/add/offline')
  await tab.getByLabel('Title').fill('On paper')
  await tab.getByLabel('Pages in the book').fill('300')
  await tab.getByLabel('Page you are on').fill('75')
  await tab.getByLabel('Started on').fill('2026-06-10')
  await tab.getByLabel('Finished on').fill('2026-06-01')
  await tab.getByLabel('It is borrowed').check()
  await tab.getByLabel('Due back on').fill('2027-02-17')
  const add = tab.getByRole('button', { name: 'Add to the library' })
  await add.click()
  expect(await tab.getByLabel('Finished on').evaluate((field: HTMLInputElement) => field.validationMessage)).toContain('before the day')
  await tab.getByLabel('Finished on').fill('')
  await add.click()
  await expect(tab.getByRole('heading', { level: 1 })).toBeFocused()
  await tab.getByRole('link', { name: 'On paper' }).click()
  await expect(tab.getByText('Reading · 25%')).toBeVisible()
  await expect(tab.getByText('Borrowed, due back')).toBeVisible()
  await expect.poll(() => sent().length, Soon).toBe(1)
  expect(sent()[0]).toMatchObject({ format: 'PHYSICAL', pageEstimate: 300, readingPercent: 0.25, physicalOwnership: 'BORROWED' })
  expect(sent()[0].fileHash).toMatch(/^physical:[\da-f-]{36}$/)
  expect(new Date(sent()[0].startedReadingAt).toDateString()).toBe('Wed Jun 10 2026')

  await tab.getByRole('button', { name: 'Pages and dates' }).click()
  await tab.getByLabel('Page you are on').fill('300')
  await tab.getByLabel('It is borrowed').uncheck()
  await tab.getByRole('button', { name: 'Save' }).click()
  await expect(tab.locator('.about .state')).toHaveText('Finished')
  await expect.poll(() => sent()[0].readingPercent, Soon).toBe(1)
  const [record] = sent()
  expect(record.physicalOwnership).toBe('OWNED')
  expect(record.borrowReturnAt).toBeUndefined()
  expect(record.finishedReadingAt).toBe(record.updatedAt)
  // An audiobook has no pages.
  await go(tab, '/add/offline')
  await tab.getByLabel('Kind').selectOption('Audiobook')
  await expect(tab.getByLabel('Pages in the book')).toHaveCount(0)
  await expect(tab.getByLabel('It is borrowed')).toHaveCount(0)
})

test('a cover that waited too long is given up, and what else waits is sent', async ({ page }) => {
  await page.goto('/tests/browser/harness.html')
  const [first, left] = await page.evaluate(async port => {
    const { harness } = window
    await harness.openStore()
    await harness.sync(port)
    const day = 24 * 60 * 60_000
    await harness.store!.putChanges('reader/library@main', [
      { kind: 'cover', at: Date.now() - 8 * day, book: 'pdf', asset: { id: 'a'.repeat(32), sha256: 'b'.repeat(64), sizeBytes: 1, uploadedAt: 1 }, blobs: { 'vayana/assets/aa/aa/a.bin': 'c'.repeat(40) } },
      { kind: 'rating', at: Date.now() - 8 * day, book: 'pdf', rating: 3 },
    ])
    const sync = () => harness.sync(port, { deviceName: 'Web', kinds: new Set(['cover', 'rating']) })
    const first = await sync().then(() => 'sent', (error: Error) => error.message)
    await sync()
    return [first, (await harness.store!.outbox()).length]
  }, port)
  expect(first).toContain('waited too long')
  expect(left).toBe(0)
  expect(sent().find(({ syncId }) => syncId === 'pdf')).toMatchObject({ rating: 3, coverAsset: null })
})
