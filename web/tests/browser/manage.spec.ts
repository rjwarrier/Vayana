import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { FakeGitHub } from '../fake-github.ts'
import { openLibrary, publish } from './connected.ts'

let fake: FakeGitHub
let port: string
test.beforeEach(async () => {
  fake = new FakeGitHub()
  port = new URL(await fake.start()).port
})
test.afterEach(() => fake.stop())

const book = (id: string, changes: object = {}) =>
  ({ syncId: id, title: `Book ${id}`, format: 'EPUB', createdAt: 1000, updatedAt: 1000, fileHash: `hash-${id}`, future: 'kept', ...changes })
async function open(context: BrowserContext, books: object[], page: string): Promise<Page> {
  await publish(fake, 'books', { books })
  const tab = await openLibrary(context, port)
  await go(tab, page)
  return tab
}
const go = (tab: Page, page: string) => tab.evaluate(page => { location.hash = page }, page)
/** The newest version of a list that the web app has sent, without what the sample library had in it. */
function sent(slice: string): any[] {
  const text = fake.pushed.flatMap(({ files }) => [...files]).findLast(([path]) => path.endsWith(`/${slice}.json`))?.[1]
  const records = text ? Object.values(JSON.parse(text)).find(Array.isArray) as any[] : []
  return records.filter(record => (record.createdAt ?? record.deletedAt ?? record.updatedAt) > 1_000_000 || /^[a-h]$/.test(record.syncId))
}
const Soon = { timeout: 15_000 }
const settled = (tab: Page) => expect(tab.locator('.sync')).toHaveText('', Soon)

test('rates, queues and edits a book', async ({ context }) => {
  const tab = await open(context, [book('a', { author: 'Someone', tagsCsv: 'one,two' }), book('h', { source: 'home_library' })], '/book/a')
  await tab.getByLabel('Rating').selectOption('3.5 out of 5')
  await tab.getByRole('button', { name: 'Add to Read next' }).click()
  await expect(tab.getByRole('button', { name: 'Remove from Read next' })).toBeVisible()
  await tab.getByRole('button', { name: 'Edit details' }).click()
  await tab.getByLabel('Title').fill('A new title')
  await tab.getByLabel('Author').fill('')
  await tab.getByLabel('Tags').fill('two, Two , three')
  await tab.getByRole('button', { name: 'Save' }).click()
  await expect(tab.getByRole('heading', { level: 1, name: 'A new title' })).toBeVisible()
  await expect.poll(() => sent('books')[0]?.title, Soon).toBe('A new title')
  await settled(tab)
  const { author: _, ...rest } = book('a')  as any
  expect(sent('books')).toEqual([
    { ...rest, title: 'A new title', tagsCsv: 'two, three', rating: 3.5, ratingUpdatedAt: expect.any(Number), updatedAt: expect.any(Number) },
    book('h', { source: 'home_library' }),
  ])
  expect(sent('reading-progress')).toMatchObject([{ syncId: 'a', readNextAddedAt: expect.any(Number) }])
  await go(tab, '/')
  await expect(tab.getByRole('heading', { name: 'Read next' })).toBeVisible()
  await go(tab, '/book/h')
  await expect(tab.getByText('come from Home Library')).toBeVisible()
  await expect(tab.getByRole('button', { name: 'Edit details' })).toHaveCount(0)
})

test('makes, renames and deletes a shelf', async ({ context }) => {
  await publish(fake, 'shelves', { shelves: [] })
  const tab = await open(context, [book('a')], '/shelves')
  const dialog = tab.getByRole('dialog')
  await tab.getByRole('button', { name: 'New shelf' }).click()
  await dialog.getByLabel('Name').fill('Holiday')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await go(tab, '/book/a')
  await tab.getByRole('button', { name: 'Shelves' }).click()
  await dialog.getByLabel('Holiday').check()
  await expect(dialog.getByLabel('Holiday')).toBeChecked()
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect.poll(() => sent('shelf-memberships').length, Soon).toBe(1)
  const [{ syncId }] = sent('shelves')
  expect(syncId).toMatch(/^shelf-[\da-f-]{36}$/)
  expect(sent('shelf-memberships')).toEqual([{ bookSyncId: 'a', shelfSyncId: syncId, createdAt: expect.any(Number) }])
  await go(tab, '/shelves')
  await tab.getByRole('button', { name: 'Edit Holiday' }).click()
  await dialog.getByLabel('Name').fill('Winter')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(tab.getByRole('link', { name: /Winter.*1 book/ })).toBeVisible()
  await tab.getByRole('button', { name: 'Edit Winter' }).click()
  await dialog.getByRole('button', { name: 'Delete shelf' }).click()
  await expect(tab.getByText('No shelves yet.')).toBeVisible()
  await expect.poll(() => sent('tombstones').map(({ entityType, syncId }) => [entityType, syncId]), Soon).toEqual([['shelf', syncId]])
  expect(sent('shelves')).toEqual([])
  expect(sent('shelf-memberships')).toEqual([])
})

test('changes several books in one commit, deletes and restores', async ({ context }) => {
  test.slow() // commits are ten seconds apart
  await publish(fake, 'shelves', { shelves: [{ syncId: 's', name: 'Holiday', createdAt: 1, updatedAt: 1 }] })
  const tab = await open(context, [book('a', { tagsCsv: 'old' }), book('b'), book('c')], '/books')
  await tab.getByRole('button', { name: 'Select books' }).click()
  await tab.getByRole('checkbox', { name: 'Book a' }).check()
  await tab.getByRole('checkbox', { name: 'Book b' }).check()
  await expect(tab.getByText('2 books selected')).toBeVisible()
  await tab.getByRole('button', { name: 'Put on a shelf' }).click()
  await expect(tab.getByRole('dialog', { name: 'Put on a shelf: 2 books' })).toBeVisible()
  await tab.getByRole('dialog').getByRole('button', { name: 'Change' }).click()
  await expect.poll(() => sent('shelf-memberships').map(({ bookSyncId }) => bookSyncId).sort(), Soon).toEqual(['a', 'b'])
  await settled(tab)
  expect(fake.pushed).toHaveLength(1)

  // What a search hides is not touched.
  await tab.getByRole('button', { name: 'Select books' }).click()
  await tab.getByRole('button', { name: 'Select all 3' }).click()
  await tab.getByRole('button', { name: 'Add tags' }).click()
  await tab.getByRole('dialog').getByLabel('Tags').fill('sea, Old')
  await tab.getByRole('dialog').getByRole('button', { name: 'Change' }).click()
  await expect.poll(() => sent('books').map(({ tagsCsv }) => tagsCsv), Soon).toEqual(['old, sea', 'sea, Old', 'sea, Old'])
  await settled(tab)
  await tab.getByRole('button', { name: 'Select books' }).click()
  await tab.getByRole('button', { name: 'Select all 3' }).click()
  await tab.getByLabel('Search books').fill('Book c')
  await expect(tab.getByText('1 book selected')).toBeVisible()
  await tab.getByLabel('Search books').fill('')
  await tab.getByRole('checkbox', { name: 'Book c' }).uncheck()
  await tab.getByRole('button', { name: 'Delete' }).click()
  await expect(tab.getByRole('dialog', { name: 'Delete 2 books?' })).toBeVisible()
  await tab.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  await expect(tab.getByRole('link', { name: /Book [ab]/ })).toHaveCount(0)
  await tab.getByRole('link', { name: 'Recently deleted (2)' }).click()
  await tab.getByRole('button', { name: 'Restore Book a' }).click()
  await expect(tab.getByText('Book a')).toHaveCount(0)
  // Its deletion was not sent yet, so no other device ever hears of it.
  await expect.poll(() => sent('books').map(({ isDeleted }) => isDeleted), Soon).toEqual([undefined, true, undefined])
  expect(sent('tombstones')).toEqual([{ syncId: 'b', entityType: 'book', deletedAt: expect.any(Number) }])
  await settled(tab)
  await tab.getByRole('button', { name: 'Restore Book b' }).click()
  await expect.poll(() => sent('books').map(({ isDeleted }) => isDeleted), Soon).toEqual([undefined, false, undefined])
  expect(sent('tombstones')).toEqual([])
  await go(tab, '/books')
  await expect(tab.getByRole('link', { name: 'Book b' })).toBeVisible()
})

test('notices when another device undoes an edit', async ({ context }) => {
  const tab = await open(context, [book('a')], '/book/a')
  const edit = async (title: string) => {
    await tab.getByRole('button', { name: 'Edit details' }).click()
    await tab.getByLabel('Title').fill(title)
    await tab.getByRole('button', { name: 'Save' }).click()
  }
  await edit('Corrected')
  await expect.poll(() => sent('books')[0]?.title, Soon).toBe('Corrected')
  await settled(tab)
  // A phone that was read on before it synced sends its whole library, with the old title and a later time.
  const phone = async () => {
    const at = Date.now() + 60_000
    const path = `vayana/snapshot-slices/${at}/books.json`
    const index = JSON.parse(fake.files.get('vayana/snapshot-latest.json')!.toString())
    index.slices.books = path
    fake.push('Phone', new Map([[path, JSON.stringify({ books: [book('a', { updatedAt: at })] })], ['vayana/snapshot-latest.json', JSON.stringify(index)]]))
    await tab.evaluate(() => dispatchEvent(new Event('online')))
  }
  await phone()
  await expect(tab.getByText('It is “Book a” again, and you had made it “Corrected”.')).toBeVisible(Soon)
  await tab.getByRole('button', { name: 'Change it again' }).click()
  await expect(tab.getByRole('heading', { level: 1, name: 'Corrected' })).toBeVisible()
  await expect(tab.getByText('you had made it')).toHaveCount(0)
  await expect.poll(() => sent('books')[0]?.title, Soon).toBe('Corrected')
})
