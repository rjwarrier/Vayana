import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { assetPath, decryptAsset, passphraseKey, sha256Hex, type AssetReference } from '../../src/crypto/envelope.ts'
import { FakeGitHub } from '../fake-github.ts'
import { epub, pdf } from './books.ts'
import { openLibrary, passphrase, publish, ready, setupFile, upload } from './connected.ts'

let fake: FakeGitHub
let port: string
test.beforeEach(async () => {
  fake = new FakeGitHub()
  port = new URL(await fake.start()).port
})
test.afterEach(() => fake.stop())

const Soon = { timeout: 20_000 }
const tale = (words: string) => epub(['one.xhtml'], { 'one.xhtml': `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body>${`<p>${words}</p>`.repeat(60)}</body></html>` })
const go = (page: Page, to: string) => page.evaluate(to => { location.hash = to }, to)
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click()
const slice = (name: string): any[] => {
  const text = fake.pushed.flatMap(({ files }) => [...files]).findLast(([path]) => path.endsWith(`/${name}.json`))?.[1]
  return text ? Object.values(JSON.parse(text)).find(Array.isArray) as any[] : []
}

async function begin(context: BrowserContext): Promise<Page> {
  const page = await context.newPage()
  await page.goto(`/tests/browser/app.html?${port}`)
  await press(page, 'Start without sync')
  await expect(page.getByRole('heading', { level: 1, name: 'Desk' })).toBeVisible(Soon)
  return page
}
async function add(page: Page, title: string, buffer: Buffer, name = `${title}.epub`): Promise<void> {
  await go(page, '/add')
  await page.getByLabel('EPUB or PDF files').setInputFiles({ name, mimeType: '', buffer })
  await page.getByLabel('Title').fill(title)
  await press(page, 'Add to the library')
  await expect(page.getByRole('link', { name: title })).toBeVisible(Soon)
}
async function setUp(page: Page, words = passphrase): Promise<void> {
  await go(page, '/settings/connection')
  await page.getByLabel('Setup file from Android').setInputFiles(setupFile)
  await page.getByLabel('Sync passphrase').fill(words)
  await page.getByLabel('Keep this browser unlocked').check()
  await press(page, 'Connect')
}
/** The titles of the books, and whether each can be opened. */
async function titles(page: Page): Promise<string[]> {
  await go(page, '/books')
  await expect(page.locator('.covers li').first()).toBeVisible(Soon)
  return (await page.locator('.covers li a').evaluateAll(links => links.map(link => link.getAttribute('aria-label') ?? link.textContent!.trim()))).sort()
}
async function reads(page: Page, title: string): Promise<void> {
  await go(page, '/books')
  await page.locator('.covers').getByRole('link', { name: title }).first().click()
  await page.getByRole('link', { name: 'Read', exact: true }).click()
  await ready(page)
}

test('a library without sync works, survives a reload, and never asks GitHub', async ({ context }) => {
  const page = await begin(context)
  await expect(page.getByText('No books here yet.')).toBeVisible()
  await page.getByRole('main').getByRole('link', { name: 'Add books' }).click()
  await add(page, 'First tale', tale('Once.'))
  await add(page, 'A paper', pdf(3), 'paper.pdf')
  await go(page, '/books')
  await expect(page.locator('.covers li')).toHaveCount(2)
  await expect(page.locator('.file-state')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Sync now' })).toHaveCount(0)
  await reads(page, 'First tale')
  await expect(page.getByRole('button', { name: /Sync now/ })).toHaveCount(0)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('b')
  await page.waitForTimeout(300)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Keep offline' })).toHaveCount(0)

  // To Recently deleted and back: the file and the cover have no other place to come from.
  await reads(page, 'A paper')
  await page.keyboard.press('Escape')
  await press(page, 'Delete')
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  await page.waitForTimeout(1500) // it has been saved by then
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible(Soon)
  await go(page, '/deleted')
  await expect(page.locator('.gone .cover img')).toBeVisible(Soon)
  await page.getByRole('button', { name: /Restore/ }).click()
  await page.waitForTimeout(1500)
  await page.reload()
  await reads(page, 'A paper')
  await expect(page.locator('.foot p')).toContainText('Page 1 of 3')
  await reads(page, 'First tale')

  await go(page, '/settings/storage')
  await expect(page.getByText('2 (')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Remove kept books' })).toHaveCount(0)
  await go(page, '/settings/connection')
  await expect(page.getByText('are only in this browser')).toBeVisible()
  expect(fake.requests).toEqual([])
})

test('sync set up later takes everything along, and joins a book that is there already', async ({ context }) => {
  const same = tale('In both places.')
  await publish(fake, 'books', { books: [{
    syncId: 'phone', title: 'On the phone', format: 'EPUB', createdAt: 1, updatedAt: 1, fileHash: await sha256Hex(new Uint8Array(same)), fileAsset: await upload(fake, same),
    readingPercent: 0.6, lastReadAt: 1000, lastLocator: 'epubcfi(/6/2!/4/40/1:0)',
  }] })
  const page = await begin(context)
  await add(page, 'Only here', tale('New.'))
  await add(page, 'My copy', same)
  await add(page, 'Unwanted', tale('Away.'))
  await reads(page, 'My copy')
  await page.keyboard.press('b')
  await page.waitForTimeout(300)
  await page.keyboard.press('Escape')
  await go(page, '/books')
  await page.locator('.covers').getByRole('link', { name: 'Unwanted' }).first().click()
  await press(page, 'Delete')
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()

  // A failed try changes nothing here.
  await setUp(page, 'wrong')
  await expect(page.locator('form').getByRole('alert')).toContainText('does not open this file')
  fake.intercept = (request, response) => request.url!.includes('snapshot-slices') && Boolean(response.writeHead(500).end('{}'))
  await setUp(page)
  await expect(page.locator('form').getByRole('alert')).toContainText('GitHub had a problem')
  fake.intercept = () => false
  await page.reload()
  expect(await titles(page)).toHaveLength(2)
  await reads(page, 'My copy')

  await setUp(page)
  await expect(page.getByRole('dialog', { name: 'GitHub sync' })).toBeVisible(Soon)
  await expect.poll(() => fake.pushed.length, Soon).toBe(1)
  await expect(page.getByText('Sent').first()).toBeVisible(Soon)
  const books = slice('books')
  expect(books.map(({ title }) => title).sort()).toEqual(['On the phone', 'Only here'])
  const added = books.find(({ title }) => title === 'Only here')
  const { fileAsset } = added as { fileAsset: AssetReference }
  const file = await decryptAsset(new Uint8Array(fake.files.get(assetPath(fileAsset))!), fileAsset, await passphraseKey(passphrase))
  expect(Buffer.from(file).equals(tale('New.'))).toBe(true)
  // Its file was there, so nothing else was uploaded.
  expect(fake.blobs.size).toBe(added.coverAsset ? 2 : 1)
  expect(slice('annotations').filter(({ type }) => type === 'BOOKMARK').map(({ bookSyncId }) => bookSyncId)).toEqual(['phone'])
  expect(books.find(({ syncId }) => syncId === 'phone')).toMatchObject({ readingPercent: 0.6 })

  await page.reload()
  expect(await titles(page)).toHaveLength(2)
  await reads(page, 'Only here')
  await page.keyboard.press('Escape')
  await go(page, '/settings/connection')
  await expect(page.getByText('reader/library (main)')).toBeVisible()
})

test('an upload that is interrupted goes on where it was, and nothing is lost', async ({ context }) => {
  await publish(fake, 'books', { books: [] })
  let page = await begin(context)
  for (const title of ['One', 'Two', 'Three']) await add(page, title, tale(title))
  const blobs = () => fake.requests.filter(request => request.startsWith('POST') && request.endsWith('/git/blobs')).length
  fake.intercept = (request, response) => {
    if (!request.url!.endsWith('/git/blobs') || blobs() <= 2) return false
    response.writeHead(500).end('{}')
    return true
  }
  await setUp(page)
  await expect(page.getByRole('dialog', { name: 'GitHub sync' }).getByRole('alert')).toContainText('GitHub had a problem', Soon)
  expect(fake.pushed).toEqual([])
  // Meanwhile all of them can be read, those that were uploaded and those that were not.
  await page.close()
  page = await context.newPage()
  await page.goto(`/tests/browser/app.html?${port}`)
  for (const title of ['One', 'Two', 'Three']) await reads(page, title)
  await page.keyboard.press('Escape')
  const before = blobs()
  fake.intercept = () => false
  await page.reload()
  await expect.poll(() => slice('books').map(({ title }) => title).sort(), Soon).toEqual(['One', 'Three', 'Two'])
  expect(blobs() - before).toBe(1)
})

test('a book that is being read stays open while it is uploaded', async ({ context }) => {
  await publish(fake, 'books', { books: [] })
  const page = await begin(context)
  await add(page, 'Read now', tale('Go on.'))
  // Its file is uploaded, and has a new id, but the library is not there yet.
  fake.intercept = (request, response) => request.url!.includes('/git/trees') && Boolean(response.writeHead(500).end('{}'))
  await setUp(page)
  await expect(page.getByRole('dialog', { name: 'GitHub sync' }).getByRole('alert')).toContainText('GitHub had a problem', Soon)
  await page.keyboard.press('Escape')
  await reads(page, 'Read now')
  const frame = await page.locator('iframe').elementHandle()
  await page.keyboard.press('b')
  await page.waitForTimeout(500)
  fake.intercept = () => false
  await page.evaluate(() => dispatchEvent(new Event('online')))
  await expect.poll(() => slice('annotations').filter(({ type }) => type === 'BOOKMARK').length, Soon).toBe(1)
  await page.waitForTimeout(500)
  expect(await frame!.evaluate(element => element.isConnected)).toBe(true)
})

test('what waited a week after its upload is uploaded once more while its file is here', async ({ context }) => {
  await publish(fake, 'books', { books: [] })
  const page = await openLibrary(context, port, true)
  fake.intercept = (request, response) => request.url!.includes('/git/trees') && Boolean(response.writeHead(500).end('{}'))
  await add(page, 'Waiting', tale('Long.'))
  await page.waitForTimeout(2500)
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>(resolve => {
      const request = indexedDB.open('vayana')
      request.onsuccess = () => resolve(request.result)
    })
    const outbox = db.transaction('outbox', 'readwrite').objectStore('outbox')
    await new Promise<void>(resolve => {
      const request = outbox.openCursor()
      request.onsuccess = () => {
        const cursor = request.result
        if (!cursor) return resolve()
        const { value } = cursor
        if (value.change.kind === 'book') {
          value.change.record.fileAsset.uploadedAt -= 9 * 24 * 60 * 60_000
          cursor.update(value)
        }
        cursor.continue()
      }
    })
    db.close()
  })
  fake.intercept = () => false
  const before = fake.blobs.size
  await page.reload()
  await expect.poll(() => slice('books').map(({ title }) => title), Soon).toEqual(['Waiting'])
  expect(fake.blobs.size).toBe(before + 1)
})
