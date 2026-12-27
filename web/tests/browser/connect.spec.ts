import { fileURLToPath } from 'node:url'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { FakeGitHub } from '../fake-github.ts'

const setupFile = fileURLToPath(new URL('../golden/library/setup.json.enc.bin', import.meta.url))
const passphrase = 'golden-passphrase-\u263a'
let fake: FakeGitHub
let address: string

test.beforeEach(async () => {
  fake = new FakeGitHub()
  address = `/tests/browser/app.html?${new URL(await fake.start()).port}`
})
test.afterEach(() => fake.stop())

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name })
/** The library is on the screen. */
const inLibrary = (page: Page) => expect(page.getByRole('heading', { name: 'Recently added' })).toBeVisible()
const settings = (page: Page) => page.getByRole('link', { name: 'Settings' }).click()
const open = async (context: BrowserContext) => {
  const page = await context.newPage()
  await page.goto(address)
  return page
}
/** From the first screen to the form. */
const toForm = async (page: Page) => {
  await button(page, 'Connect my library').click()
  await expect(heading(page, 'Connect your library')).toBeFocused()
}
async function byFile(page: Page, words = passphrase) {
  await toForm(page)
  await page.getByLabel('Setup file from Android').setInputFiles(setupFile)
  await page.getByLabel('Sync passphrase').fill(words)
}
async function byHand(page: Page, changes: Record<string, string> = {}) {
  await toForm(page)
  await page.getByLabel('By hand').check()
  const fields = {
    'GitHub owner': 'reader', Repository: 'library', Branch: 'main', 'GitHub token': 'golden-token-not-real',
    'Sync passphrase': passphrase, ...changes,
  }
  for (const [label, value] of Object.entries(fields)) await page.getByLabel(label, { exact: true }).fill(value)
}
async function connected(page: Page, keep = false) {
  await byFile(page)
  if (keep) await page.getByLabel('Keep this browser unlocked').check()
  await button(page, 'Connect').click()
  await inLibrary(page)
}
/** Everything the browser has stored, as text. */
const stored = (page: Page) => page.evaluate(async () => {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('vayana')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  const values: unknown[] = []
  for (const name of db.objectStoreNames) {
    values.push(...await new Promise<unknown[]>(resolve => {
      const request = db.transaction(name).objectStore(name).getAll()
      request.onsuccess = () => resolve(request.result)
    }))
  }
  db.close()
  return JSON.stringify([values, { ...localStorage }, { ...sessionStorage }, document.cookie], (_, value) =>
    value instanceof Uint8Array ? new TextDecoder('latin1').decode(value)
      : value instanceof CryptoKey ? { extractable: value.extractable } : value)
})

test('connects with a setup file, locks on reload and unlocks', async ({ context }) => {
  const page = await open(context)
  await expect(heading(page, 'Welcome to Vayana')).toBeFocused()
  await connected(page)
  await expect(heading(page, 'Desk')).toBeFocused()
  await settings(page)
  await expect(page.getByText('reader/library (main)')).toBeVisible()
  await page.goBack()
  const kept = await stored(page)
  expect(kept).toContain('Title of reading')
  expect(kept).not.toContain('golden-token-not-real')
  expect(kept).not.toContain('golden-passphrase')
  expect(kept).not.toContain('extractable')

  await page.reload()
  await expect(heading(page, 'Unlock Vayana')).toBeVisible()
  await page.getByLabel('Sync passphrase').fill('wrong')
  await button(page, 'Unlock').click()
  await expect(page.getByRole('alert')).toContainText('That passphrase is not right')
  await expect(page.getByLabel('Sync passphrase')).toBeFocused()
  fake.requests.length = 0
  await page.getByLabel('Sync passphrase').fill(passphrase)
  await button(page, 'Unlock').click()
  await inLibrary(page)
  await settings(page)
  await expect(page.getByRole('main').getByText(/Last synced/).first()).toBeVisible()
  expect(fake.requests).toEqual(['GET /repos/reader/library/git/ref/heads/main'])
})

test('connects by hand', async ({ context }) => {
  const page = await open(context)
  await byHand(page)
  await page.keyboard.press('Enter')
  await inLibrary(page)
})

test('a browser kept unlocked opens without the passphrase until it is locked, in every tab', async ({ context }) => {
  const page = await open(context)
  await connected(page, true)
  expect(await stored(page)).toContain('{"extractable":false}')
  const other = await open(context)
  await inLibrary(other)
  await settings(page)
  await button(page, 'Lock').click()
  await expect(heading(page, 'Unlock Vayana')).toBeVisible()
  await expect(heading(other, 'Unlock Vayana')).toBeVisible()
  expect(await stored(page)).not.toContain('extractable')
})

test('disconnecting asks first, then removes everything in every tab', async ({ context }) => {
  const page = await open(context)
  await connected(page, true)
  const other = await open(context)
  await inLibrary(other)
  await settings(page)
  await button(page, 'Disconnect').click()
  await expect(button(page, 'Cancel')).toBeFocused()
  await button(page, 'Cancel').click()
  await expect(heading(page, 'Settings')).toBeVisible()
  await button(page, 'Disconnect').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Disconnect' }).click()
  await expect(page.getByText('delete it on GitHub too')).toBeVisible()
  await expect(heading(other, 'Welcome to Vayana')).toBeVisible()
  expect(await stored(page)).toBe('[[],{},{},""]')
})

test('a public repository needs a clear yes', async ({ context }) => {
  fake.isPrivate = false
  const page = await open(context)
  await byFile(page)
  await button(page, 'Connect').click()
  await expect(page.getByRole('alert')).toContainText('Anyone on the internet can read your book titles, highlights, notes')
  expect(await stored(page)).toBe('[[],{},{},""]')
  await button(page, 'Connect to the public repository anyway').click()
  await inLibrary(page)
})

const failures: { name: string; message: string; focus?: string; fields?: Record<string, string>; arrange?: () => void }[] = [
  { name: 'an expired token', message: 'did not accept the token', focus: 'GitHub token', fields: { 'GitHub token': 'expired' } },
  { name: 'a missing repository', message: 'could not find this', focus: 'Repository', fields: { Repository: 'other' } },
  { name: 'a missing branch', message: 'no branch with that name', focus: 'Branch', fields: { Branch: 'other' } },
  { name: 'a wrong passphrase', message: 'does not open the books', focus: 'Sync passphrase', fields: { 'Sync passphrase': 'wrong' } },
  { name: 'a repository without a library', message: 'no Vayana library in this repository yet',
    arrange: () => fake.files.set('vayana/snapshot-latest.json', null) },
  { name: 'an empty repository', message: 'no Vayana library in this repository yet', arrange: () => {
    fake.intercept = (request, response) => {
      if (!request.url!.includes('/git/ref/')) return false
      response.writeHead(409).end('{}')
      return true
    }
  } },
  { name: 'a name in use', message: 'Another device already uses this name', focus: 'Name for this browser',
    fields: { 'Name for this browser': 'Pixel 9' }, arrange: () => { fake.devices = ['pixel-9.json'] } },
  { name: 'a library from a newer Vayana', message: 'saved by a newer Vayana', arrange: () =>
    fake.files.set('vayana/snapshot-latest.json', Buffer.from('{"formatVersion":1,"sliceVersion":3}')) },
  { name: 'no connection', message: 'could not be reached', arrange: () => {
    fake.intercept = request => {
      request.socket.destroy()
      return true
    }
  } },
]

test('each problem has its own message, and nothing is kept', async ({ context }) => {
  const page = await open(context)
  for (const { name, message, focus, fields, arrange } of failures) {
    await test.step(name, async () => {
      fake.files.clear()
      fake.devices = []
      fake.intercept = () => false
      arrange?.()
      await page.reload()
      await byHand(page, fields)
      await button(page, 'Connect').click()
      await expect(page.getByRole('alert')).toContainText(message)
      if (focus) await expect(page.getByLabel(focus, { exact: true })).toBeFocused()
      expect(await stored(page)).toBe('[[],{},{},""]')
    })
  }
})

test('problems with the setup file have their own messages', async ({ context }) => {
  const page = await open(context)
  await byFile(page, 'wrong')
  await button(page, 'Connect').click()
  await expect(page.getByRole('alert')).toContainText('That passphrase does not open this file')
  await page.getByLabel('Setup file from Android').setInputFiles({ name: 'x', mimeType: '', buffer: Buffer.from('a photo') })
  await button(page, 'Connect').click()
  await expect(page.getByRole('alert')).toContainText('This is not a Vayana sync setup file')
  expect(fake.requests).toEqual([])
})

test('a separate token is used instead of the one in the file', async ({ context }) => {
  const page = await open(context)
  await byFile(page)
  await page.getByLabel('Separate token for this browser').fill('expired')
  await button(page, 'Connect').click()
  await expect(page.getByRole('alert')).toContainText('did not accept the token')
  await expect(page.getByLabel('Separate token for this browser')).toBeFocused()
})

test('a token that expires later is reported beside the library', async ({ context }) => {
  const page = await open(context)
  await connected(page)
  fake.intercept = (_, response) => {
    response.writeHead(401).end('{}')
    return true
  }
  await settings(page)
  await page.getByRole('main').getByRole('button', { name: 'Sync now' }).first().click()
  await expect(page.getByRole('alert').first()).toContainText('did not accept the token')
  await page.goBack()
  await inLibrary(page)
})
