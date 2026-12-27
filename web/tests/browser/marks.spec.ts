import { readFile } from 'node:fs/promises'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { FakeGitHub } from '../fake-github.ts'
import { epub, pdf } from './books.ts'
import { openLibrary, publish, upload, ready, tool } from './connected.ts'

let fake: FakeGitHub
let port: string
test.beforeEach(async () => {
  fake = new FakeGitHub()
  port = new URL(await fake.start()).port
})
test.afterEach(() => fake.stop())

const words = 'One two three four five six seven eight nine ten.'
const page = `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body>${
  Array.from({ length: 6 }, (_, index) => `<p id="p${index}">Paragraph ${index}. ${words}</p>`).join('')}</body></html>`

async function read(context: BrowserContext, annotations: object[] = [], content = epub(['one.xhtml'], { 'one.xhtml': page }), format = 'EPUB'): Promise<Page> {
  await publish(fake, 'books', { books: [{ syncId: 'b', title: 'A book', format, createdAt: 1, fileHash: 'hash-b', fileAsset: await upload(fake, content) }] })
  await publish(fake, 'annotations', { annotations })
  const tab = await openLibrary(context, port)
  await tab.evaluate(() => { location.hash = '/read/b' })
  await ready(tab)
  await expect(tab.locator('.foot p')).toContainText('%')
  await tab.waitForTimeout(300)
  return tab
}
const section = (tab: Page) => tab.frames().find(frame => frame.url().startsWith('blob:'))!
/** Drags over the words from [from] up to and with [to] in a paragraph. */
async function drag(tab: Page, paragraph: string, from: string, to: string): Promise<void> {
  const [start, end] = await section(tab).locator(paragraph).evaluate((element, [from, to]) => {
    const node = element.firstChild as Text
    const edge = (offset: number) => {
      const range = document.createRange()
      range.setStart(node, offset)
      range.setEnd(node, offset + 1)
      const { left, top, height } = range.getBoundingClientRect()
      return { x: left, y: top + height / 2 }
    }
    return [edge(node.data.indexOf(from!)), edge(node.data.indexOf(to!) + to!.length)]
  }, [from, to])
  const frame = (await (await section(tab).frameElement()).boundingBox())!
  await tab.mouse.move(frame.x + start!.x + 1, frame.y + start!.y)
  await tab.mouse.down()
  await tab.mouse.move(frame.x + end!.x, frame.y + end!.y, { steps: 6 })
  await tab.mouse.up()
  await expect(tab.getByRole('toolbar', { name: 'Selected text' })).toBeVisible()
}
const popup = (tab: Page) => tab.getByRole('toolbar', { name: 'Selected text' })
const drawn = (tab: Page) => tab.evaluate(() => {
  const view = document.querySelector('iframe')!.contentDocument!.querySelector('foliate-view') as unknown as
    { renderer: { getContents(): { overlayer?: { element: SVGElement } }[] } }
  return view.renderer.getContents().reduce((count, { overlayer }) => count + (overlayer?.element.childElementCount ?? 0), 0)
})
/** The newest version of a list that the web app has sent, by id. */
function sent(slice: string): any[] {
  const text = fake.pushed.flatMap(({ files }) => [...files]).findLast(([path]) => path.endsWith(`/${slice}.json`))?.[1]
  return text ? Object.values(JSON.parse(text)).find(Array.isArray) as any[] : []
}
/** Syncs until nothing waits. By itself the reader does so every ten minutes. A deletion is held back for a few seconds. */
const settled = (tab: Page) => expect(async () => {
  await tab.locator('.sync-link').press('Enter')
  await expect(tab.getByRole('dialog').locator('.steps .done')).toHaveCount(4)
  await tab.keyboard.press('Escape')
  await expect(tab.locator('.sync-link')).toHaveAttribute('aria-label', /Sync now$/, { timeout: 500 })
}).toPass({ timeout: 25_000 })

test('marks a passage, joins marks that overlap, and sends the result', async ({ context }) => {
  // Marks from another version of the file must not keep these from being drawn or joined.
  const tab = await read(context, [
    mark({ syncId: 'no-cfi', locator: 'x' }), mark({ syncId: 'no-file', locator: 'epubcfi(/6/40!/4/2/1:0)' }),
    mark({ syncId: 'broken', locator: 'epubcfi(/6/2!/4/4[p1],/1:14' }),
  ])
  await drag(tab, '#p1', 'One', 'three')
  await popup(tab).getByRole('button', { name: 'Highlight in green' }).click()
  await expect(popup(tab)).toHaveCount(0)
  await expect.poll(() => drawn(tab)).toBe(1)
  await drag(tab, '#p1', 'two', 'five')
  await tab.keyboard.press('4')
  await expect(popup(tab)).toHaveCount(0)
  await drag(tab, '#p2', 'six', 'seven')
  await popup(tab).getByRole('button', { name: 'Underline' }).click()
  await expect.poll(() => drawn(tab)).toBe(2)
  await drag(tab, '#p3', 'nine', 'ten')
  await tab.keyboard.press('n')
  await tab.getByLabel('Note', { exact: true }).fill('Why ten?')
  await tab.getByRole('button', { name: 'Save' }).click()
  await expect(tab.getByRole('dialog')).toHaveCount(0)
  await expect.poll(() => drawn(tab)).toBe(3)
  await settled(tab)
  const records = sent('annotations').filter(({ syncId }) => syncId.startsWith('annotation-'))
  expect(records.filter(({ isDeleted }) => !isDeleted).map(({ type, colorKey, selectedText, readerNote }) => [type, colorKey, selectedText, readerNote])).toEqual([
    ['HIGHLIGHT', 'pink', 'One two three four five', undefined], ['UNDERLINE', 'yellow', 'six seven', undefined], ['NOTE', 'yellow', 'nine ten', 'Why ten?'],
  ])
  for (const { syncId, bookSyncId, locator, createdAt, updatedAt } of records) {
    expect([syncId, bookSyncId, locator]).toEqual([expect.stringMatching(/^annotation-[\da-f-]{36}$/), 'b', expect.stringMatching(/^epubcfi\(/)])
    expect(createdAt > 0 && updatedAt >= createdAt).toBe(true)
  }
  // Closing a selection does not close the book.
  await drag(tab, '#p1', 'nine', 'ten')
  await tab.keyboard.press('Escape')
  await expect(popup(tab)).toHaveCount(0)
  await expect(tab.locator('.reader')).toBeVisible()
})

const mark = (changes: object) => ({
  syncId: 'm', bookSyncId: 'b', type: 'HIGHLIGHT', colorKey: 'green', locator: 'epubcfi(/6/2!/4/4[p1],/1:14,/1:21)', selectedText: 'One two', chapterTitle: 'One',
  createdAt: 1000, updatedAt: 1000, isDeleted: false, future: 'kept', ...changes,
})
const click = async (tab: Page, paragraph: string, word: string) => {
  const place = await section(tab).locator(paragraph).evaluate((element, word) => {
    const range = document.createRange()
    const node = element.firstChild as Text
    range.setStart(node, node.data.indexOf(word))
    range.setEnd(node, node.data.indexOf(word) + word.length)
    const { left, top, width, height } = range.getBoundingClientRect()
    return { x: left + width / 2, y: top + height / 2 }
  }, word)
  const frame = (await (await section(tab).frameElement()).boundingBox())!
  await tab.mouse.click(frame.x + place.x, frame.y + place.y)
}

test('changes a mark, and takes back its deletion', async ({ context }) => {
  test.slow() // it waits twice until a deletion may be sent
  const tab = await read(context, [mark({})])
  await expect.poll(() => drawn(tab)).toBe(1)
  await click(tab, '#p1', 'One')
  const dialog = tab.getByRole('dialog')
  await dialog.getByLabel('blue').check()
  await dialog.getByLabel('Note', { exact: true }).fill('A thought')
  await dialog.getByLabel('Question for flashcards').fill('What?')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await settled(tab)
  expect(sent('annotations')).toEqual([mark({ colorKey: 'blue', readerNote: 'A thought', reviewQuestion: 'What?', updatedAt: expect.any(Number) })])

  await tool(tab, 'Notes')
  await dialog.getByRole('button', { name: 'Edit' }).click()
  await dialog.getByRole('button', { name: 'Delete' }).click()
  await expect.poll(() => drawn(tab)).toBe(0)
  await tab.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => drawn(tab)).toBe(1)
  await settled(tab)
  expect(sent('tombstones')).toEqual([]) // no other device ever saw it gone
  expect(sent('annotations')[0]).toMatchObject({ readerNote: 'A thought', isDeleted: false })

  // In the notebook, and this time for good.
  await tab.evaluate(() => { location.hash = '/notebook/b' })
  await tab.getByRole('button', { name: 'Edit' }).click()
  await dialog.getByRole('button', { name: 'Delete' }).click()
  await expect(tab.getByText('Nothing found.').first()).toBeVisible()
  await expect.poll(() => sent('tombstones').map(({ syncId, entityType }) => [syncId, entityType]), { timeout: 25_000 }).toContainEqual(['m', 'annotation'])
  expect(sent('annotations')[0]).toMatchObject({ syncId: 'm', isDeleted: true })
  await expect(tab.getByRole('button', { name: 'Undo' })).toHaveCount(0)
})

test('bookmarks a page, and says which marks this copy does not have', async ({ context }) => {
  const tab = await read(context, [
    mark({ syncId: 'nowhere', locator: 'epubcfi(/6/40!/4/2/1:0)' }), mark({ syncId: 'elsewhere', selectedText: 'Words of another edition' }), mark({}),
  ])
  await tab.keyboard.press('b')
  await expect(tab.getByRole('img', { name: 'Bookmark' })).toBeVisible()
  await tool(tab, 'Notes')
  const list = tab.getByRole('dialog')
  await expect(list.getByText('Not found in this copy of the book.')).toHaveCount(2)
  await expect(list.getByRole('listitem').filter({ hasText: 'One two' }).filter({ hasText: 'Not found' })).toHaveCount(1) // the one that is nowhere
  await expect(list.getByRole('listitem').filter({ hasText: 'Bookmark' })).toHaveCount(1)
  await tab.keyboard.press('Escape')
  await settled(tab)
  expect(sent('annotations').find(({ type }) => type === 'BOOKMARK')).toMatchObject({ colorKey: 'bookmark', selectedText: '', locator: expect.stringMatching(/^epubcfi/) })
  await tool(tab, 'Bookmark')
  await expect(tab.getByRole('button', { name: 'Bookmark', exact: true })).toHaveAttribute('aria-pressed', 'false')
  await expect(tab.getByRole('img', { name: 'Bookmark' })).toHaveCount(0)
})

test('marks words in a PDF', async ({ context }) => {
  const tab = await read(context, [], pdf(3), 'PDF')
  /** The first line of the page that is on the screen. */
  const line = async () => {
    for (const frame of tab.frames()) {
      const found = frame.locator('.textLayer span').first()
      if (await found.isVisible().catch(() => false)) return found
    }
    return null
  }
  const place = async () => {
    await expect.poll(async () => Boolean(await line())).toBe(true)
    return (await (await line())!.boundingBox())!
  }
  const box = await place()
  const text = (await (await line())!.textContent())!
  await tab.mouse.move(box.x + 2, box.y + box.height / 2)
  await tab.mouse.down()
  await tab.mouse.move(box.x + box.width - 2, box.y + box.height / 2, { steps: 6 })
  await tab.mouse.up()
  await popup(tab).getByRole('button', { name: 'Highlight in blue' }).click()
  await settled(tab)
  expect(sent('annotations')).toHaveLength(1)
  const [record] = sent('annotations')
  expect(record).toMatchObject({ type: 'HIGHLIGHT', colorKey: 'blue', locator: expect.stringMatching(/^epubcfi\(\/6\/2!/) })
  expect(text).toContain(record.selectedText)
  expect(record.selectedText.length).toBeGreaterThan(text.length / 2)
  // It is still there after opening the book again, and can be tapped.
  await tab.keyboard.press('Escape')
  await expect(tab.locator('.foot')).toHaveCount(0)
  await tab.evaluate(() => { location.hash = '/read/b' })
  const again = await place()
  await tab.waitForTimeout(500) // the engine draws the marks of a PDF a moment after its words
  await tab.mouse.click(again.x + again.width / 2, again.y + again.height / 2)
  await expect(tab.getByRole('dialog').getByText(record.selectedText)).toBeVisible()
})

test('the notebook filters by colour and book, and saves Markdown', async ({ context }) => {
  await publish(fake, 'books', { books: ['b', 'c'].map(id => ({ syncId: id, title: `Book ${id}`, format: 'EPUB', createdAt: 1, fileHash: id })) })
  await publish(fake, 'annotations', { annotations: [mark({}), mark({ syncId: 'n', colorKey: 'pink', selectedText: 'Pink' }), mark({ syncId: 'o', bookSyncId: 'c', selectedText: 'Other' })] })
  const tab = await openLibrary(context, port)
  await tab.evaluate(() => { location.hash = '/notebook' })
  await expect(tab.getByText('3 notes')).toBeVisible()
  await tab.getByLabel('Colour').selectOption('green')
  await expect(tab.getByRole('status').filter({ hasText: '2 notes' })).toBeVisible()
  await tab.getByRole('link', { name: /Book c/ }).click()
  await expect(tab.locator('.notes li')).toHaveText([/Other/])
  const [download] = await Promise.all([tab.waitForEvent('download'), tab.getByRole('button', { name: 'Save as a Markdown file' }).last().click()])
  expect(download.suggestedFilename()).toBe('Book c.md')
  expect(await readFile(await download.path(), 'utf8')).toMatch(/^---\ntitle: "Book c"\n[\s\S]*\n> Other\n/)
})
