import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { FakeGitHub } from '../fake-github.ts'
import { epub } from './books.ts'
import { openLibrary, publish, upload, ready } from './connected.ts'

const Manifest = 'vayana/snapshot-latest.json'
let fake: FakeGitHub
let port: string

test.beforeEach(async () => {
  fake = new FakeGitHub()
  port = new URL(await fake.start()).port
  const paragraphs = Array.from({ length: 120 }, (_, index) => `<p>Paragraph ${index} of a story that goes on for a good while.</p>`).join('')
  const chapter = `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body>${paragraphs}</body></html>`
  await publish(fake, 'books', { books: [{
    syncId: 'b', title: 'A book', format: 'EPUB', createdAt: 1, updatedAt: 1, fileHash: 'hash-b', totalReadingSeconds: 600, startedReadingAt: 1,
    fileAsset: await upload(fake, epub(['one.xhtml'], { 'one.xhtml': chapter })),
  }] })
})
test.afterEach(() => fake.stop())

const open = async (page: Page) => {
  await page.evaluate(() => { location.hash = '/read/b' })
  await ready(page)
  await expect(foot(page)).toContainText('%')
}
const foot = (page: Page) => page.locator('.foot p')
async function turn(page: Page, times = 1): Promise<void> {
  for (let count = 0; count < times; count++) {
    const before = await foot(page).textContent()
    await page.keyboard.press('ArrowRight')
    await expect(foot(page)).not.toHaveText(before!)
    await page.waitForTimeout(400) // the page slides in
  }
}
/** What the web app has sent about the book, in its newest version. */
function sent(slice: string): any {
  const files = fake.pushed.filter(({ message }) => message.startsWith('Sync Web')).flatMap(({ files }) => [...files])
  const text = files.findLast(([path]) => path.endsWith(`/${slice}.json`))?.[1]
  const records = text ? Object.values(JSON.parse(text)).find(Array.isArray) as any[] : []
  return records.find(({ syncId, bookSyncId }) => (bookSyncId ?? syncId) === 'b')
}
const unreachable = () => {
  fake.intercept = (request, response) => {
    void request
    response.destroy()
    return true
  }
}
const reachable = () => { fake.intercept = () => false }
const comeOnline = (page: Page) => page.evaluate(() => { dispatchEvent(new Event('online')) })
const again = async (context: BrowserContext) => {
  const page = await context.newPage()
  await page.goto(`/tests/browser/app.html?${port}`)
  await expect(page.getByRole('heading', { level: 1, name: 'Desk' })).toBeVisible()
  return page
}

test('closing a book sends the place and the time read, in one commit', async ({ context }) => {
  const page = await openLibrary(context, port)
  await open(page)
  await page.waitForTimeout(2200) // sooner, a turn is only the page settling, as on the Kindle
  await turn(page, 2)
  await expect(page.locator('.sync-link')).toHaveAttribute('aria-label', /Waiting to sync$/)
  expect(fake.pushed).toHaveLength(0)
  await page.keyboard.press('Escape')
  await expect.poll(() => fake.pushed.length).toBe(1)
  const place = sent('reading-progress')
  expect(place).toMatchObject({ syncId: 'b', fileHash: 'hash-b', lastLocator: expect.stringMatching(/^epubcfi\(/) })
  expect(place.readingPercent).toBeGreaterThan(0)
  const session = sent('reading-sessions')
  expect(session).toMatchObject({ bookSyncId: 'b', bookFileHash: 'hash-b', activeIntervals: expect.stringMatching(/^\d+:\d+$/) })
  expect(session.deviceName).toMatch(/^Web/)
  await expect(page.locator('.sync')).toHaveText('')
  // Opening it again is no reading, and goes to the same page.
  await open(page)
  await page.waitForTimeout(500)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(1500)
  expect(fake.pushed).toHaveLength(1)
})

for (const [minutes, name] of [['5', 'every five minutes'], ['0', 'only at the end']]) test(`while reading it syncs ${name}, as chosen`, async ({ context }) => {
  const page = await openLibrary(context, port, false, page => page.clock.install())
  await page.evaluate(() => { location.hash = '/settings/sync' })
  await page.getByLabel('Sync while reading').selectOption(minutes!)
  await open(page)
  await page.clock.runFor(3000)
  await turn(page)
  await page.clock.runFor(4 * 60_000)
  expect(fake.pushed).toHaveLength(0)
  await turn(page)
  await page.clock.runFor(70_000)
  if (minutes === '5') {
    await expect.poll(() => fake.pushed.length).toBe(1)
    await expect(page.locator('.sync-link')).toHaveAttribute('aria-label', /Sync now$/)
    await turn(page)
    await page.clock.runFor(4 * 60_000)
    expect(fake.pushed).toHaveLength(1)
    await page.clock.runFor(70_000)
    await expect.poll(() => fake.pushed.length).toBe(2)
  } else {
    await page.clock.runFor(30 * 60_000)
    expect(fake.pushed).toHaveLength(0)
    await page.keyboard.press('Escape')
    await page.clock.runFor(2000)
    await expect.poll(() => fake.pushed.length).toBe(1)
  }
  // The long gap in between counted as one page, not as minutes.
  expect(sent('reading-sessions').durationSeconds).toBeLessThan(120)
})

test('a window shows how far a sync is, what it did and what went wrong', async ({ context }) => {
  const page = await openLibrary(context, port)
  await open(page)
  await page.waitForTimeout(2200)
  await turn(page)
  let release = () => {}
  const held = new Promise<void>(resolve => { release = resolve })
  let holding = true
  fake.intercept = (request, response) => {
    if (!holding || request.method !== 'POST') return false
    holding = false
    void held.then(() => response.writeHead(500).end('{}'))
    return true
  }
  await page.getByRole('button', { name: /Waiting to sync/ }).press('Enter')
  const window = page.getByRole('dialog', { name: 'GitHub sync' })
  await expect(window.locator('.steps .running')).toContainText('Send your changes')
  await expect(window.locator('.steps .done')).toHaveCount(2)
  // It goes on behind a closed window.
  await window.getByRole('button', { name: 'Hide' }).click()
  await expect(window).toHaveCount(0)
  await page.getByRole('button', { name: /Syncing…/ }).press('Enter')
  release()
  await expect(window.locator('.steps .failed')).toContainText('Send your changes')
  await expect(window.getByRole('alert')).not.toBeEmpty()
  await window.getByRole('button', { name: 'Try again' }).click()
  await expect(window.locator('.steps')).toContainText(/Sent \d changes?\./)
  await expect(window.locator('.steps .done')).toHaveCount(4)
  expect(fake.pushed).toHaveLength(1)
  await window.getByRole('button', { name: 'Close' }).last().click()
  await expect(window).toHaveCount(0)
})

test('what was read without a network survives a restart and is sent once', async ({ context }) => {
  const page = await openLibrary(context, port, true)
  await open(page)
  unreachable()
  await page.waitForTimeout(2200) // sooner, a turn is only the page settling, as on the Kindle
  await turn(page, 3)
  const where = (await foot(page).textContent())!.split(' · ')[0]!
  await page.waitForTimeout(300) // closing in the middle of storing a page turn may lose that one
  await page.close()

  const later = await again(context)
  await expect(later.getByText('GitHub cannot be reached.')).toBeVisible()
  await expect(later.locator('.sync')).toHaveText('Waiting to sync')
  await open(later)
  await expect(foot(later)).toContainText(where)
  await later.keyboard.press('Escape')
  reachable()
  await comeOnline(later)
  await expect.poll(() => fake.pushed.length).toBe(1)
  await expect(later.locator('.sync')).toHaveText('')
  await comeOnline(later)
  await later.waitForTimeout(800)
  expect(fake.pushed).toHaveLength(1)
  await later.evaluate(() => { location.hash = '/settings/log' })
  await expect(later.locator('.log')).toContainText('Sent 2 changes.')
  await expect(later.locator('.log')).not.toContainText('golden-token')
})

test('a newer place on another device is offered, not taken', async ({ context }) => {
  const page = await openLibrary(context, port)
  await open(page)
  await turn(page)
  const manifest = JSON.parse(fake.files.get(Manifest)?.toString() ?? await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>(resolve => { const request = indexedDB.open('vayana'); request.onsuccess = () => resolve(request.result) })
    return new Promise<string>(resolve => { const get = db.transaction('meta').objectStore('meta').get('library'); get.onsuccess = () => resolve(get.result.manifest) })
  }))
  const at = Date.now() + 5000
  const folder = `vayana/snapshot-slices/${at}`
  Object.assign(manifest.slices, { readingProgress: `${folder}/reading-progress.json`, readingSessions: `${folder}/reading-sessions.json` })
  fake.push('Kindle', new Map([
    [`${folder}/reading-progress.json`, JSON.stringify({ books: [{ syncId: 'b', fileHash: 'hash-b', lastLocator: 'other reader', readingPercent: 0.7, lastReadAt: at, updatedAt: at, totalReadingSeconds: 700 }], exportedAt: at, deviceLabel: 'Kindle' })],
    [`${folder}/reading-sessions.json`, JSON.stringify({ readingSessions: [{ syncId: 'k', bookSyncId: 'b', startedAt: at - 60_000, endedAt: at, durationSeconds: 60, deviceName: 'Kindle' }] })],
    [Manifest, JSON.stringify(manifest)],
  ]))
  await comeOnline(page)
  const offer = page.locator('.offer')
  await expect(offer).toContainText(/You read on to 70% \(page \d+\)\. You are now at \d+% \(page \d+\)\./)
  await expect(offer).toContainText(/Last synced .*\d+:\d\d.* from Kindle/)
  await page.screenshot({ path: 'test-results/shots/offer.png' })
  await page.setViewportSize({ width: 320, height: 640 })
  await expect(offer).toBeVisible()
  await page.screenshot({ path: 'test-results/shots/offer-phone.png' })
  await page.setViewportSize({ width: 1000, height: 700 })
  expect(Number(/ (\d+)%/.exec((await foot(page).textContent())!)![1])).toBeLessThan(50)
  await offer.getByRole('button', { name: 'Go there' }).click()
  await expect(offer).toHaveCount(0)
  await expect.poll(async () => Number(/ (\d+)%/.exec((await foot(page).textContent())!)![1])).toBeGreaterThan(50)
  // Reading on from there is newer again, although this computer's clock is behind.
  await turn(page)
  await page.keyboard.press('Escape')
  await expect.poll(() => sent('reading-progress')?.lastReadAt ?? 0, { timeout: 15_000 }).toBeGreaterThan(at)
})

test('a status is shown at once and sent', async ({ context }) => {
  const page = await openLibrary(context, port)
  await page.evaluate(() => { location.hash = '/book/b' })
  const status = page.getByLabel('Status')
  await status.selectOption('Finished')
  await expect(page.locator('.state')).toContainText('Finished')
  await status.selectOption('Read again from the start')
  await expect(page.locator('.state')).toContainText('Reading')
  await status.selectOption('Paused')
  await expect(page.locator('.state')).toContainText('Paused')
  // On a slow computer an earlier choice may have gone out already. The last one follows it.
  await expect.poll(() => sent('reading-progress')?.readingDisposition, { timeout: 15_000 }).toBe('PAUSED')
  await expect(page.locator('.state')).toContainText('Paused')
})

test('an expired token is replaced without losing what waits', async ({ context }) => {
  const page = await openLibrary(context, port, true)
  fake.token = 'another-made-up-token'
  await page.evaluate(() => { location.hash = '/book/b' })
  await page.getByLabel('Status').selectOption('Paused')
  await expect(page.getByText(/did not accept the token/)).toBeVisible()
  await expect(page.locator('.sync')).toHaveText('Not synced')
  await page.getByRole('link', { name: 'Replace the token' }).click()
  await page.getByLabel('New token').fill('wrong-made-up-token')
  await page.getByRole('button', { name: 'Replace the token' }).click()
  await expect(page.locator('section').getByText(/did not accept the token/)).toBeVisible()
  await page.getByLabel('New token').fill('another-made-up-token')
  await page.getByRole('button', { name: 'Replace the token' }).click()
  await expect(page.getByText('The new token is in use.')).toBeVisible()
  await expect.poll(() => sent('reading-progress')?.readingDisposition, { timeout: 15_000 }).toBe('PAUSED')
  await page.reload()
  await expect(page.locator('.last-sync')).toHaveText(/^Last synced \d/)
})

test('a token that may only read is explained, and disconnecting warns first', async ({ context }) => {
  const page = await openLibrary(context, port)
  fake.canWrite = false
  await page.evaluate(() => { location.hash = '/book/b' })
  await page.getByLabel('Status').selectOption('Paused')
  await expect(page.getByText(/may only read/)).toBeVisible()
  await page.evaluate(() => { location.hash = '/settings' })
  await expect(page.getByText('1 change has not been sent to GitHub yet.', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Disconnect' }).click()
  await expect(page.getByRole('dialog')).toContainText('Disconnecting now would lose that.')
})
