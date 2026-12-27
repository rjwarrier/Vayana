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

interface Voices { said: { text: string; voice?: string; rate: number }[]; finish(): void }
const chapter = (...paragraphs: string[]) =>
  `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body>${paragraphs.map(text => `<p>${text}</p>`).join('')}</body></html>`

/** Opens a book with voices that say nothing: [finish] ends the sentence that is being said. */
async function read(context: BrowserContext, voices: [name: string, lang: string, local: boolean][]): Promise<Page> {
  await publish(fake, 'books', { books: [{ syncId: 'b', title: 'A book', format: 'EPUB', createdAt: 1, fileAsset: await upload(fake, epub(['one.xhtml', 'two.xhtml'], {
    'one.xhtml': chapter('First sentence. Second sentence.'), 'two.xhtml': chapter('The next chapter.'),
  })) }] })
  const page = await openLibrary(context, port, false, async page => void await page.addInitScript(voices => {
    const all = window as unknown as Voices & { speaking: any; SpeechSynthesisUtterance: unknown }
    all.said = []
    all.finish = () => all.speaking.onend()
    all.SpeechSynthesisUtterance = class { text: string; constructor(text: string) { this.text = text } }
    Object.defineProperty(window, 'speechSynthesis', { value: {
      getVoices: () => list, cancel: () => undefined, addEventListener: () => undefined, removeEventListener: () => undefined,
      speak: (speech: any) => {
        all.said.push({ text: speech.text.trim(), voice: speech.voice?.name, rate: speech.rate })
        all.speaking = speech
        speech.onstart()
      },
    } })
    const list = voices.map(([name, lang, localService]) => ({ name, lang, localService, voiceURI: name }))
  }, voices))
  await page.evaluate(() => { location.hash = '/read/b' })
  await ready(page)
  await page.waitForTimeout(300)
  return page
}
const said = (page: Page) => page.evaluate(() => (window as unknown as Voices).said.map(({ text }) => text))
const last = (page: Page) => page.evaluate(() => (window as unknown as Voices).said.at(-1))
const finish = (page: Page) => page.evaluate(() => (window as unknown as Voices).finish())
const bar = (page: Page) => page.getByRole('group', { name: 'Read aloud' })
const start = (page: Page) => tool(page, 'Read aloud')

test('reads on into the next chapter, marks the sentence, pauses and changes speed', async ({ context }) => {
  const page = await read(context, [['Cloud', 'en-US', false], ['Own', 'en-GB', true], ['Other', 'de-DE', true]])
  await start(page)
  await expect.poll(() => said(page)).toEqual(['First sentence.'])
  expect(await last(page)).toMatchObject({ voice: 'Own' })
  const marks = () => page.evaluate(() => {
    const view = document.querySelector('iframe')!.contentDocument!.querySelector('foliate-view') as any
    return view.renderer.getContents().reduce((count: number, { overlayer }: any) => count + (overlayer?.element.childElementCount ?? 0), 0)
  })
  await expect.poll(marks).toBe(1)
  await expect(bar(page).getByLabel('Voice').getByRole('option')).toHaveText(['Own', 'Cloud (online)'])
  await finish(page)
  await expect.poll(() => said(page)).toEqual(['First sentence.', 'Second sentence.'])
  await bar(page).getByRole('button', { name: 'Pause' }).click()
  await bar(page).getByLabel('Speed').selectOption('1.5')
  await bar(page).getByRole('button', { name: 'Play' }).click()
  await expect.poll(() => last(page)).toMatchObject({ text: 'Second sentence.', rate: 1.5 })
  await finish(page)
  await expect.poll(() => last(page)).toMatchObject({ text: 'The next chapter.', rate: 1.5 })
  await finish(page)
  await expect(bar(page)).toHaveCount(0)
  await expect.poll(marks).toBe(0)
})

test('a voice that needs the internet is only used when it is chosen, and kept', async ({ context }) => {
  const page = await read(context, [['Cloud', 'en-US', false]])
  await start(page)
  await expect(bar(page)).toContainText('sends the text of the book')
  await expect(bar(page).getByRole('button', { name: 'Play' })).toBeDisabled()
  expect(await said(page)).toEqual([])
  await bar(page).getByLabel('Voice').selectOption('Cloud (online)')
  expect(await said(page)).toEqual([])
  await bar(page).getByRole('button', { name: 'Play' }).click()
  await expect.poll(() => last(page)).toMatchObject({ text: 'First sentence.', voice: 'Cloud' })
  // Going elsewhere in the book ends the reading.
  await tool(page, 'Progress')
  await page.getByRole('slider').press('End')
  await expect(bar(page)).toHaveCount(0)
})

test('says so when there is no voice for the language', async ({ context }) => {
  const page = await read(context, [['Other', 'de-DE', true]])
  await start(page)
  await expect(bar(page)).toContainText('No voice available')
  await bar(page).getByRole('button', { name: 'Close' }).click()
  await expect(bar(page)).toHaveCount(0)
})

test('leaving the book while it is read stops the voice without an error', async ({ context }) => {
  const page = await read(context, [['Here', 'en-US', true]])
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await start(page)
  await expect.poll(() => said(page)).toEqual(['First sentence.'])
  await page.evaluate(() => { location.hash = '/books' })
  await expect(page.getByRole('heading', { level: 1, name: 'Books' })).toBeVisible()
  await expect(page.locator('iframe')).toHaveCount(0)
  await finish(page)
  expect([await said(page), errors]).toEqual([['First sentence.'], []])
})
