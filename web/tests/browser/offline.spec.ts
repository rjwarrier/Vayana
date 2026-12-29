import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type BrowserContext, type BrowserType, type Page } from '@playwright/test'
import { preview, type PreviewServer } from 'vite'
import { FakeGitHub } from '../fake-github.ts'
import { epub, hostileBook, pdf } from './books.ts'
import { starDict, tarGz } from '../stardict.ts'
import { passphrase, publish, setupFile, tool, upload, ready } from './connected.ts'

// A server of its own, so that it can be switched off and can publish a new version of the app.
let folder: string
let server: PreviewServer
let address: string
let fake: FakeGitHub
let context: BrowserContext

test.beforeEach(async ({ playwright, browserName }) => {
  folder = await mkdtemp(join(tmpdir(), 'vayana-'))
  await cp('dist-test', join(folder, 'site'), { recursive: true })
  fake = new FakeGitHub()
  const github = new URL(await fake.start()).port
  server = await preview({
    mode: 'test', logLevel: 'silent', build: { outDir: join(folder, 'site') },
    preview: { port: 20_000 + Math.floor(Math.random() * 20_000), strictPort: false },
  })
  address = `${server.resolvedUrls!.local[0]}tests/browser/app.html?${github}`
  context = await launch(playwright[browserName], browserName)
})
test.afterEach(async () => {
  await context.close()
  await stop()
  await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
})

const launch = (type: BrowserType, name: string) => type.launchPersistentContext(join(folder, 'profile'), {
  viewport: { width: 1000, height: 700 }, serviceWorkers: 'allow',
  executablePath: name === 'firefox' ? process.env.FIREFOX_EXE : undefined,
})
async function stop() {
  fake.stop()
  const { httpServer } = server
  if ('closeAllConnections' in httpServer) httpServer.closeAllConnections()
  await server.close().catch(() => undefined)
}
async function connect(): Promise<Page> {
  const page = await context.newPage()
  await page.goto(address)
  await page.getByRole('button', { name: 'Connect my library' }).click()
  await page.getByLabel('Setup file from Android').setInputFiles(setupFile)
  await page.getByLabel('Sync passphrase').fill(passphrase)
  await page.getByLabel('Keep this browser unlocked').check()
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Desk' })).toBeVisible({ timeout: 15_000 })
  return page
}
const go = (page: Page, hash: string) => page.evaluate(hash => { location.hash = hash }, hash)

test('kept books open with the network off, after a restart', async ({ playwright, browserName }) => {
  test.setTimeout(100_000)
  const chapter = '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body><p>Read on the train.</p></body></html>'
  await publish(fake, 'books', { books: [
    { syncId: 'e', title: 'Kept', format: 'EPUB', createdAt: 1, fileAsset: await upload(fake, epub(['one.xhtml'], { 'one.xhtml': chapter })) },
    { syncId: 'p', title: 'Kept PDF', format: 'PDF', createdAt: 1, fileAsset: await upload(fake, pdf(3)) },
    { syncId: 'h', title: 'Hostile', format: 'EPUB', createdAt: 1, fileAsset: await upload(fake, hostileBook()) },
    { syncId: 'x', title: 'Printed', format: 'PHYSICAL', createdAt: 1 },
    { syncId: 'n', title: 'Not kept', format: 'EPUB', createdAt: 1, fileAsset: await upload(fake, epub(['one.xhtml'], { 'one.xhtml': chapter + ' ' })) },
  ] })
  const page = await connect()
  for (const id of ['e', 'p', 'h']) {
    await go(page, `#/book/${id}`)
    await page.getByRole('button', { name: 'Keep offline' }).click()
    // With a PDF come the 188 files of its reader, which take a while on a busy computer.
    await expect(page.getByText('In this browser, also without a network.')).toBeVisible({ timeout: 45_000 })
  }
  await go(page, '#/books')
  const states = () => page.locator('.covers .file-state').evaluateAll(all => all.map(state => `${state.closest('a')!.querySelector('b')!.textContent}: ${state.textContent}`).sort())
  await expect.poll(states).toEqual(['Hostile: Downloaded', 'Kept PDF: Downloaded', 'Kept: Downloaded', 'Not kept: In cloud'])
  await go(page, '#/settings/storage')
  await expect(page.getByText(/^3 \(/)).toBeVisible()
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))

  await context.close()
  await stop()
  context = await launch(playwright[browserName], browserName)
  const later = await context.newPage()
  await later.goto(address)
  await expect(later.getByText('GitHub cannot be reached.')).toBeVisible()

  const section = () => later.frames().find(frame => frame.url().startsWith('blob:'))!
  await go(later, '#/read/e')
  await ready(later)
  await expect(section().getByText('Read on the train.')).toBeVisible()
  await go(later, '#/read/p')
  await ready(later)
  await expect(later.locator('.foot p')).toContainText('Page 1 of 3')
  // The app's own policy comes from the kept files too.
  await go(later, '#/read/h')
  await ready(later)
  expect(await later.evaluate(() => (window as unknown as { ran?: string[] }).ran ?? [])).toEqual([])
  expect(await later.evaluate(async () => (await fetch('/reader.html')).headers.get('content-security-policy'))).toContain("script-src 'self'")
  await go(later, '#/read/n')
  await expect(later.getByRole('alert')).toContainText('could not be reached')

  await go(later, '#/settings/storage')
  await later.getByRole('button', { name: 'Remove kept books' }).click()
  await expect(later.getByText('None')).toBeVisible()
  await go(later, '#/books')
  await expect(later.locator('.file-state.inCloud')).toHaveCount(4)
  // A printed book is in neither place.
  await expect(later.locator('.covers li')).toHaveCount(5)
  // First use of the dictionary worker must also work when the server is gone.
  await go(later, '#/settings/dictionary')
  await later.locator('input[type=file]').setInputFiles({
    name: 'offline-dictionary.tar.gz', mimeType: 'application/gzip',
    buffer: tarGz(starDict('Train dictionary', [['train', 'A railway vehicle.']])),
  })
  await expect(later.getByText('Installed: Train dictionary', { exact: true })).toBeVisible()
})

test('a book has the built-in fonts with the network off, and its page counts are used again', async () => {
  test.setTimeout(100_000)
  const chapter = '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body><p id="p">Read <b>on</b> the <i>train</i>.</p></body></html>'
  const page = await context.newPage()
  // Also one that the browser's own cache could answer: it need not have the file next time.
  const asked: string[] = []
  page.on('request', request => {
    if (/^http.*\/fonts\//.test(request.url()) && request.frame().url().startsWith('blob:')) asked.push(request.url())
  })
  // The app keeps no page counts yet, so they are kept here, as Android does it.
  await page.addInitScript(() => {
    type Reader = Window['VayanaReader']
    const saved = () => JSON.parse(localStorage.getItem('counts') ?? '[]') as object[]
    let reader: Reader
    if (location.pathname.endsWith('/reader.html')) {
      Object.defineProperty(window, 'VayanaReader', {
        get: () => reader,
        set: (engine: Reader) => { reader = { ...engine, open: (url, cfi) => engine.open(url, cfi, { book: 'tale', layouts: saved() }) } },
      })
    }
    addEventListener('message', ({ data }) => {
      if (data?.type === 'pageCounts') localStorage.setItem('counts', JSON.stringify([...saved(), data.payload]))
      if (data?.type === 'relocate') document.documentElement.dataset.counted = String(!data.payload.totalPagesEstimated)
    })
  })
  const counted = () => expect(page.locator('html')).toHaveAttribute('data-counted', 'true', { timeout: 15_000 })
  const measured = () => page.evaluate(() => JSON.parse(localStorage.getItem('counts') ?? '[]').length as number)
  const loaded = () => page.frames().find(frame => frame.url().startsWith('blob:') && frame.parentFrame()!.url().endsWith('/reader.html'))!
    .evaluate(() => [...document.fonts].filter(({ status }) => status === 'loaded').map(({ family, weight, style }) => `${family.replaceAll(/['"]/g, '')} ${weight} ${style}`))
    .catch(() => [])

  await page.goto(address)
  await page.getByRole('button', { name: 'Start without sync' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Desk' })).toBeVisible({ timeout: 15_000 })
  await go(page, '#/add')
  await page.getByLabel('EPUB or PDF files').setInputFiles({ name: 'tale.epub', mimeType: '', buffer: epub(['one.xhtml', 'two.xhtml'], { 'one.xhtml': chapter, 'two.xhtml': chapter }) })
  await page.getByLabel('Title').fill('Tale')
  await page.getByRole('button', { name: 'Add to the library' }).click()
  await page.getByRole('link', { name: 'Tale' }).first().click()
  await page.getByRole('link', { name: 'Read', exact: true }).click()
  await ready(page)
  await counted()
  expect(await measured()).toBe(1)
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))

  await stop()
  asked.length = 0
  await page.reload()
  await ready(page)
  await expect.poll(loaded).toEqual(expect.arrayContaining(['Libron 400 normal', 'Libron 700 normal', 'Libron 400 italic']))
  expect(asked).toEqual([])
  // Before the reload the fonts came from other addresses.
  await counted()
  expect(await measured()).toBe(1)
  await tool(page, 'Style')
  for (const name of ['Literata', 'Inter', 'Manrope', 'JetBrains Mono']) {
    await page.getByRole('button', { name, exact: true }).click()
    await expect.poll(loaded).toContain(`Vayana ${name} 400 700 normal`)
  }
  expect(asked).toEqual([])

  // A font that was chosen before is there from the start.
  await page.reload()
  await ready(page)
  await expect.poll(loaded).toContain('Vayana JetBrains Mono 400 700 normal')
  expect(asked).toEqual([])
})

test('a new version waits until the user agrees', async () => {
  const page = await connect()
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: 'Desk' })).toBeVisible()
  const worker = join(folder, 'site', 'sw.js')
  const script = await readFile(worker, 'utf8')
  await writeFile(worker, script.replace(/const Version = '\w+'/, "const Version = 'next'"))
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then(registration => registration!.update()).then(() => undefined))
  const caches = () => page.evaluate(() => window.caches.keys())
  await expect(page.getByText('A new version of Vayana is ready.')).toBeVisible({ timeout: 15_000 })
  expect(await caches()).toHaveLength(2)
  await page.evaluate(() => { (window as unknown as { old: boolean }).old = true })
  await page.getByRole('button', { name: 'Update now' }).click()
  await expect.poll(() => page.evaluate(() => 'old' in window).catch(() => true)).toBe(false)
  await expect(page.getByRole('heading', { level: 1, name: 'Desk' })).toBeVisible()
  await expect(page.getByText('A new version of Vayana is ready.')).toHaveCount(0)
  await expect.poll(caches).toEqual(['vayana-next'])
})
