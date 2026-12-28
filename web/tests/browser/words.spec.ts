import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { FakeGitHub } from '../fake-github.ts'
import { wordNet } from '../wordnet.ts'
import { epub, zip } from './books.ts'
import { openLibrary, publish, upload, ready } from './connected.ts'

let fake: FakeGitHub
let port: string
test.beforeEach(async () => {
  fake = new FakeGitHub()
  port = new URL(await fake.start()).port
})
test.afterEach(() => fake.stop())

/** The newest version of the words that the web app has sent, by word. */
function sent(): Record<string, any> {
  const text = fake.pushed.flatMap(({ files }) => [...files]).findLast(([path]) => path.endsWith('/vocabulary-cards.json'))?.[1]
  return Object.fromEntries((text ? JSON.parse(text).vocabularyCards : []).map((card: any) => [card.word, card]))
}
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 2, name, exact: true })

test('reviews the words that are due, five at a time', async ({ context }) => {
  await publish(fake, 'vocabulary-cards', { vocabularyCards: [
    ...Array.from({ length: 6 }, (_, index) => ({ syncId: `w${index}`, word: `word${index}`, definition: `Meaning ${index}`, sentence: `With word${index}.`, bookTitle: 'A book', createdAt: 1000 + index, known: false })),
    { syncId: 'known', word: 'known', definition: 'x', createdAt: 1, known: true }, { syncId: 'later', word: 'later', definition: 'x', createdAt: 1, dueAt: Date.now() + 1e9 },
  ] })
  const page = await openLibrary(context, port)
  await expect(page.getByText('(6 words due)')).toBeVisible()
  await page.getByRole('link', { name: 'Review words' }).click()
  await expect(page.getByText('1 of 5')).toBeVisible()
  for (const [index, grade] of ['Again', 'Good', 'Easy', 'Good', 'Good'].entries()) {
    await expect(heading(page, `word${index}`)).toBeVisible()
    if (index) await expect(heading(page, `word${index}`)).toBeFocused()
    await expect(page.getByText(`Meaning ${index}`)).toHaveCount(0)
    await expect(page.getByRole('button', { name: grade })).toHaveCount(0)
    await page.getByRole('button', { name: 'Show the definition' }).click()
    await expect(page.getByText(`Meaning ${index}`)).toBeVisible()
    await page.getByRole('button', { name: grade }).click()
  }
  await expect(heading(page, 'Nice work')).toBeVisible()
  await page.getByRole('button', { name: 'Review more' }).click()
  await expect(heading(page, 'word5')).toBeVisible()
  await expect.poll(() => [0, 1, 2, 5].map(index => sent()[`word${index}`]?.intervalDays), { timeout: 20_000 }).toEqual([0, 1, 4, undefined])
  expect(sent().word1).toMatchObject({ repetitions: 1, sentence: 'With word1.', known: false })
})

test('no words yet', async ({ context }) => {
  await publish(fake, 'vocabulary-cards', { vocabularyCards: [] })
  const page = await openLibrary(context, port)
  await expect(page.getByRole('link', { name: 'Review words' })).toHaveCount(0)
  await page.evaluate(() => { location.hash = '/words' })
  await expect(page.getByText('Nothing due right now')).toBeVisible()
})

const chapter = '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body><p id="p">Susurrus of leaves in the morning.</p></body></html>'
async function read(context: BrowserContext, answer: (word: string) => { status: number; json?: object } | null, language = 'en'): Promise<{ page: Page; asked: string[] }> {
  const asked: string[] = []
  await context.route('https://en.wiktionary.org/**', route => {
    asked.push(route.request().url())
    const reply = answer(route.request().url().split('/').at(-1)!)
    return reply ? route.fulfill({ ...reply, headers: { 'access-control-allow-origin': '*' } }) : route.abort()
  })
  await publish(fake, 'books', { books: [{ syncId: 'b', title: 'A book', format: 'EPUB', createdAt: 1, fileAsset: await upload(fake, epub(['one.xhtml'], { 'one.xhtml': chapter }, language)) }] })
  const page = await openLibrary(context, port)
  await page.evaluate(() => { location.hash = '/read/b' })
  await ready(page)
  await page.waitForTimeout(300)
  return { page, asked }
}
async function select(page: Page): Promise<void> {
  const section = page.frames().find(frame => frame.url().startsWith('blob:'))!
  const frame = (await (await section.frameElement()).boundingBox())!
  const word = await section.locator('#p').evaluate(element => {
    const range = document.createRange()
    range.setStart(element.firstChild!, 0)
    range.setEnd(element.firstChild!, 8)
    const { left, right, top, height } = range.getBoundingClientRect()
    return { left, right, y: top + height / 2 }
  })
  await page.mouse.move(frame.x + word.left + 1, frame.y + word.y)
  await page.mouse.down()
  await page.mouse.move(frame.x + word.right, frame.y + word.y, { steps: 5 })
  await page.mouse.up()
}
const define = (page: Page) => page.getByRole('toolbar', { name: 'Selected text' }).getByRole('button', { name: 'Define' })

test('looks a word up only after asking, and saves it for review', async ({ context }) => {
  const { page, asked } = await read(context, word => word === 'susurrus'
    ? { status: 200, json: { en: [{ partOfSpeech: 'Noun', language: 'English', definitions: [{ definition: 'A <b onclick="x">whispering</b> sound.', examples: ['the susurrus of the leaves'] }] }] } }
    : { status: 404, json: {} })
  await select(page)
  await define(page).click()
  const sheet = page.getByRole('dialog', { name: '“Susurrus”' })
  await expect(sheet.getByText('sent to en.wiktionary.org')).toBeVisible()
  expect(asked).toEqual([])
  await sheet.getByRole('button', { name: 'Use Wiktionary' }).click()
  await expect(sheet.getByText('A whispering sound.')).toBeVisible()
  expect(asked.map(url => url.split('/').at(-1))).toEqual(['Susurrus', 'susurrus'])
  await expect(sheet.getByRole('link', { name: /Open on the web/ })).toHaveAttribute('href', 'https://en.wiktionary.org/wiki/susurrus')
  await sheet.getByRole('button', { name: 'Add to vocabulary review' }).click()
  await expect(sheet.getByText('Saved to vocabulary')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /Waiting to sync/ }).press('Enter')
  await expect.poll(() => sent().susurrus, { timeout: 20_000 }).toMatchObject({ definition: 'A whispering sound.', bookSyncId: 'b', bookTitle: 'A book', known: false })
  expect(sent().susurrus.sentence).toBeUndefined()
  const counters = fake.pushed.flatMap(({ files }) => [...files]).findLast(([path]) => path.endsWith('/word-lookup-counters.json'))![1]
  expect(JSON.parse(counters).wordLookupCounters.find((one: any) => one.word === 'susurrus')).toMatchObject({ count: 1 })

  // It can be turned off again.
  await page.keyboard.press('Escape')
  await page.evaluate(() => { location.hash = '/settings/dictionary' })
  await page.getByRole('switch', { name: 'Use Wiktionary' }).uncheck()
  await page.reload()
  expect(await page.evaluate(() => localStorage.getItem('vayana.wiktionary'))).toBeNull()
})

test('says when a word is not found or Wiktionary cannot be reached', async ({ context }) => {
  let online = false
  const { page } = await read(context, () => online ? { status: 404, json: {} } : null)
  await page.evaluate(() => localStorage.setItem('vayana.wiktionary', 'on'))
  await select(page)
  await define(page).click()
  const sheet = page.getByRole('dialog', { name: '“Susurrus”' })
  await expect(sheet.getByRole('alert')).toContainText('could not be reached')
  online = true
  await sheet.getByRole('button', { name: 'Try again' }).click()
  await expect(sheet.getByText('has no entry for “Susurrus”')).toBeVisible()
})

test('Wikipedia is asked only when its button is pressed', async ({ context }) => {
  const { page } = await read(context, () => ({ status: 404, json: {} }))
  const asked: string[] = []
  await context.route('https://*.wikipedia.org/**', route => {
    asked.push(route.request().url())
    return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, json: {
      title: 'Susurrus', description: 'album', extract: 'Susurrus is <b>an</b> album.', content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Susurrus' } },
    } })
  })
  await select(page)
  await define(page).click()
  const sheet = page.getByRole('dialog', { name: '“Susurrus”' })
  await expect(sheet.getByText('This sends “Susurrus” to wikipedia.org')).toBeVisible()
  expect(asked).toEqual([])
  await sheet.getByRole('button', { name: 'Look up in Wikipedia' }).click()
  await expect(sheet.getByText('Susurrus is <b>an</b> album.')).toBeVisible()
  await expect(sheet.getByRole('link', { name: /Open on the web/ })).toHaveAttribute('href', 'https://en.wikipedia.org/wiki/Susurrus')
  expect(asked).toEqual(['https://en.wikipedia.org/api/rest_v1/page/summary/Susurrus'])
})

// ---- The offline dictionary ----

const dictionary = zip(wordNet([
  ['noun', ['susurrus'], 'the indistinct sound of people whispering; "a soft susurrus of conversation"'],
  ...['first', 'second', 'third', 'fourth'].map((name): ['verb', string[], string] => ['verb', ['susurrus'], `the ${name} way to whisper`]),
]))
const other = zip(wordNet([['noun', ['zebra'], 'a striped horse']]))
const asFile = (buffer: Buffer) => ({ name: 'dictionary.zip', mimeType: 'application/zip', buffer })
const installed = (page: Page) => page.getByText('Open English WordNet is on this device')

test('the offline dictionary explains a word without sending it anywhere', async ({ context }) => {
  const { page, asked } = await read(context, () => ({ status: 200, json: { en: [{ partOfSpeech: 'Noun', definitions: [{ definition: 'From Wiktionary.' }] }] } }))
  // Even with Wiktionary on, the word stays here.
  await page.evaluate(() => { localStorage.setItem('vayana.wiktionary', 'on'); location.hash = '/settings/dictionary' })
  await page.locator('input[type=file]').setInputFiles({ name: 'x.zip', mimeType: 'application/zip', buffer: Buffer.from('no zip') })
  await expect(page.getByRole('alert').filter({ hasText: 'isn’t a dictionary Vayana can read' })).toBeVisible()
  await page.locator('input[type=file]').setInputFiles(asFile(dictionary))
  await expect(installed(page)).toContainText('1 words')

  await page.evaluate(() => { location.hash = '/read/b' })
  await ready(page)
  await page.waitForTimeout(300)
  const outside: string[] = []
  page.on('request', request => { if (/^https?:/.test(request.url()) && new URL(request.url()).hostname !== '127.0.0.1') outside.push(request.url()) })
  await select(page)
  await define(page).click()
  const sheet = page.getByRole('dialog', { name: '“Susurrus”' })
  await expect(sheet.getByText('the indistinct sound of people whispering')).toBeVisible()
  await expect(sheet.getByText('“a soft susurrus of conversation”')).toBeVisible()
  await expect(sheet.getByText('From Open English WordNet, CC BY 4.0.')).toBeVisible()
  await expect(sheet.getByText('the fourth way')).toHaveCount(0)
  await sheet.getByRole('button', { name: 'Show all 5 meanings' }).click()
  await expect(sheet.getByText('the fourth way')).toBeVisible()
  await sheet.getByRole('button', { name: 'Add to vocabulary review' }).click()
  await expect(sheet.getByText('Saved to vocabulary')).toBeVisible()
  expect([asked, outside]).toEqual([[], []])

  // Removed, the setting for Wiktionary counts again.
  await page.keyboard.press('Escape')
  await page.evaluate(() => { location.hash = '/settings/dictionary' })
  await page.getByRole('button', { name: 'Remove dictionary' }).click()
  await expect(page.getByRole('button', { name: /^Download/ })).toBeVisible()
  await page.evaluate(() => { location.hash = '/read/b' })
  await ready(page)
  await page.waitForTimeout(300)
  await select(page)
  await define(page).click()
  await expect(sheet.getByRole('listitem').filter({ hasText: 'From Wiktionary.' })).toBeVisible()
})

test('gets the dictionary while reading, and asks Wiktionary for one word only when told to', async ({ context }) => {
  let here = false
  await context.route('**/dictionary/*.zip', route => here ? route.fulfill({ body: other, contentType: 'application/zip' }) : route.fulfill({ status: 404, body: '' }))
  const { page, asked } = await read(context, () => ({ status: 200, json: { en: [{ partOfSpeech: 'Noun', definitions: [{ definition: 'A whisper.' }] }] } }))
  await select(page)
  await define(page).click()
  const sheet = page.getByRole('dialog', { name: '“Susurrus”' })
  await sheet.getByRole('button', { name: 'Download (9.6 MB)' }).click()
  await expect(sheet.getByRole('alert')).toContainText('Couldn’t download the dictionary')
  here = true
  await sheet.getByRole('button', { name: 'Download (9.6 MB)' }).click()
  await expect(sheet.getByText('The offline dictionary has no entry for “Susurrus”.')).toBeVisible()
  await expect(sheet.getByText('This sends “Susurrus” to en.wiktionary.org')).toBeVisible()
  expect(asked).toEqual([])
  await sheet.getByRole('button', { name: 'Look up in Wiktionary' }).click()
  await expect(sheet.getByText('A whisper.')).toBeVisible()
  expect(asked).toHaveLength(1)
  // That was for this word only.
  expect(await page.evaluate(() => localStorage.getItem('vayana.wiktionary'))).toBeNull()
  await page.keyboard.press('Escape')
  await select(page)
  await define(page).click()
  await expect(sheet.getByText('The offline dictionary has no entry')).toBeVisible()
  expect(asked).toHaveLength(1)
})

test('a book in another language is not explained by the English dictionary', async ({ context }) => {
  const { page, asked } = await read(context, () => ({ status: 200, json: { fr: [{ partOfSpeech: 'Noun', definitions: [{ definition: 'In French.' }] }] } }), 'fr')
  await page.evaluate(() => { location.hash = '/settings/dictionary' })
  await page.locator('input[type=file]').setInputFiles(asFile(dictionary))
  await expect(installed(page)).toBeVisible()
  await page.evaluate(() => { location.hash = '/read/b' })
  await ready(page)
  await page.waitForTimeout(300)
  await select(page)
  await define(page).click()
  const sheet = page.getByRole('dialog', { name: '“Susurrus”' })
  await expect(sheet.getByRole('button', { name: /^Download/ })).toHaveCount(0)
  expect(asked).toEqual([])
  await sheet.getByRole('button', { name: 'Use Wiktionary' }).click()
  await expect(sheet.getByText('In French.')).toBeVisible()
})
