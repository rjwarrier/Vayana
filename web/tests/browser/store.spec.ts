import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { zipSlice } from '../../src/sync/zip.ts'
import { FakeGitHub } from '../fake-github.ts'

const manifestPath = 'vayana/snapshot-latest.json'
const progressPath = 'vayana/snapshot-slices/6000/reading-progress.zip'
let fake: FakeGitHub
let port: string

test.beforeEach(async () => {
  fake = new FakeGitHub()
  port = new URL(await fake.start()).port
})
test.afterEach(() => fake.stop())

async function tab(context: BrowserContext): Promise<Page> {
  const page = await context.newPage()
  await page.goto('/tests/browser/harness.html')
  await page.evaluate(() => window.harness.openStore())
  return page
}
const sync = (page: Page) => page.evaluate(at => window.harness.sync(at), port)
const saved = (page: Page) => page.evaluate(() => window.harness.loadLibrary(window.harness.store!))
const documents = (page: Page) => page.evaluate(async () => [...(await window.harness.store!.library())?.documents.keys() ?? []])
const files = () => fake.requests.filter(request => request.includes('/contents/'))

/** Publishes a new version whose reading positions are in a new file, which may be missing. */
async function publish(page: Page, progress: Buffer | null) {
  const manifest = JSON.parse(await page.evaluate(async () => (await window.harness.store!.library())!.manifest))
  manifest.slices.readingProgress = progressPath
  fake.files.set(manifestPath, Buffer.from(JSON.stringify(manifest)))
  fake.files.set(progressPath, progress)
  fake.commit = 'b'.repeat(40)
}

test('the library is there after a restart, without the network', async ({ context }) => {
  const page = await tab(context)
  const synced = (await sync(page))!
  expect(synced.snapshot.books).toHaveLength(9)
  await page.close()
  fake.requests.length = 0
  expect(await saved(await tab(context))).toEqual(synced)
  expect(fake.requests).toEqual([])
})

test('deleting the database and syncing again restores the same library', async ({ context }) => {
  const page = await tab(context)
  const first = await sync(page)
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase('vayana')
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
  }))
  await page.reload()
  await page.evaluate(() => window.harness.openStore())
  expect(await saved(page)).toBeNull()
  expect(await sync(page)).toEqual(first)
  expect(await saved(page)).toEqual(first)
})

test('a part that fails leaves the previous library, and the next sync goes on from there', async ({ context }) => {
  const page = await tab(context)
  const first = await sync(page)
  await publish(page, null)
  await expect(sync(page)).rejects.toThrow(/could not find/)
  expect(await saved(page)).toEqual(first)

  fake.files.set(progressPath, Buffer.from(await zipSlice(JSON.stringify({
    books: [{ fileHash: 'hash-reading', lastLocator: 'epubcfi(/6/10)', lastReadAt: 6000, readingPercent: 0.75 }],
  }))))
  fake.requests.length = 0
  const second = (await sync(page))!
  expect(second.snapshot.books.find(book => book.syncId === 'reading')!.readingPercent).toBe(0.75)
  expect(files()).toHaveLength(2)
  expect(await saved(page)).toEqual(second)
  const kept = await documents(page)
  expect(kept).toContain(progressPath)
  expect(kept).not.toContain('vayana/snapshot-slices/5000/reading-progress.zip')
})

test('two tabs syncing at once download each file once and both show the result', async ({ context }) => {
  const tabs = [await tab(context), await tab(context)]
  const [one, two] = await Promise.all(tabs.map(sync))
  expect(one).toEqual(two)
  expect(files().length).toBeGreaterThan(1)
  expect(new Set(files()).size).toBe(files().length - 1) // the second tab, showing nothing yet, reads the index itself

  // Later only one tab downloads the change; the other finds it in the shared storage.
  await publish(tabs[0]!, Buffer.from(await zipSlice('{"books":[]}')))
  fake.requests.length = 0
  const [three, four] = await Promise.all(tabs.map(sync))
  expect(three!.commit).toBe(fake.commit)
  expect(three).toEqual(four)
  expect(files()).toHaveLength(2)
  expect(await Promise.all(tabs.map(sync))).toEqual([null, null])
})

test('disconnecting during a sync leaves nothing behind', async ({ context }) => {
  const page = await tab(context)
  let release = () => {}
  const held = new Promise<void>(resolve => { release = resolve })
  let reached = () => {}
  const waiting = new Promise<void>(resolve => { reached = resolve })
  await context.route('**/api/**/tombstones.zip*', async route => {
    reached()
    await held
    await route.continue()
  })
  const result = sync(page).then(() => 'saved', () => 'refused')
  await waiting
  await page.evaluate(() => window.harness.store!.wipe())
  release()
  expect(await result).toBe('refused')
  // A tab that did not notice cannot start another sync either.
  await expect(page.evaluate(() => window.harness.store!.head('reader/library@main'))).rejects.toThrow(/no longer connected/)
  expect(await saved(page)).toBeNull()
  expect(await page.evaluate(() => window.harness.store!.document('vayana/snapshot-slices/4000/books.zip'))).toBeUndefined()
})

test('another repository never gets the files of the first', async ({ context }) => {
  const page = await tab(context)
  await sync(page)
  expect(await page.evaluate(async () => {
    const store = window.harness.store!
    await store.putFile('reader/library@main', 'asset', new Uint8Array([1]))
    await store.useRepository('reader/other@main')
    return [await store.library(), await store.file('asset') ?? null,
      await store.document('vayana/snapshot-slices/4000/books.zip') ?? null]
  })).toEqual([null, null, null])
})

test('a book of the largest size is kept', async ({ context }) => {
  const page = await tab(context)
  const digest = await page.evaluate(async () => {
    const { store, sha256Hex } = window.harness
    const bytes = new Uint8Array(60 * 1024 * 1024 + 53)
    for (let at = 0; at < bytes.length; at += 65_536) crypto.getRandomValues(bytes.subarray(at, at + 65_536))
    await store!.useRepository('reader/library@main')
    await store!.putFile('reader/library@main', 'large', bytes)
    return sha256Hex(bytes)
  })
  await page.close()
  expect(await (await tab(context)).evaluate(async () =>
    window.harness.sha256Hex((await window.harness.store!.file('large'))!))).toBe(digest)
})

test('a library of 2,000 books opens within a second', async ({ context }) => {
  const page = await tab(context)
  await sync(page)
  const taken = await page.evaluate(async () => {
    const store = window.harness.store!
    const { manifest, commit, etag, documents } = (await store.library())!
    const texts = new Map(documents)
    const replace = (path: string, array: string, count: number, record: (index: number) => object) =>
      texts.set(path, JSON.stringify({ [array]: Array.from({ length: count }, (_, index) => record(index)) }))
    const words = 'Some words of about the usual length. '.repeat(8)
    replace('vayana/snapshot-slices/4000/books.zip', 'books', 2_000, index =>
      ({ syncId: `b${index}`, fileHash: `h${index}`, title: `Book ${index}`, description: words + words, updatedAt: 1 }))
    replace('vayana/snapshot-slices/4000/annotations.zip', 'annotations', 20_000, index =>
      ({ syncId: `a${index}`, bookSyncId: `b${index % 2_000}`, selectedText: words, updatedAt: 1 }))
    for (const [path, text] of texts) await store.putDocument('reader/library@main', path, text)
    await store.saveLibrary('reader/library@main', { manifest, commit, etag }, new Set(texts.keys()))
    const start = performance.now()
    const library = (await window.harness.loadLibrary(store))!
    return { books: library.snapshot.books.length, milliseconds: Math.round(performance.now() - start) }
  })
  console.log(`2,000 books and 20,000 highlights: ${taken.milliseconds} ms in ${test.info().project.name}`)
  expect(taken.books).toBe(2_000)
  expect(taken.milliseconds).toBeLessThan(1_000)
})

test('storage made by the first version is kept when covers are added to it', async ({ context }) => {
  const page = await context.newPage()
  await page.goto('/tests/browser/harness.html')
  expect(await page.evaluate(async () => {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('vayana', 1)
      request.onupgradeneeded = () => {
        for (const name of ['meta', 'documents', 'files']) request.result.createObjectStore(name)
        request.transaction!.objectStore('meta').put('reader/library@main', 'repository')
        request.transaction!.objectStore('documents').put('kept', 'path')
      }
      request.onsuccess = () => {
        request.result.close()
        resolve()
      }
      request.onerror = () => reject(request.error)
    })
    await window.harness.openStore()
    const store = window.harness.store!
    await store.putCover('reader/library@main', 'cover', new Uint8Array([1, 2]))
    return [await store.document('path'), (await store.cover('cover'))?.length]
  })).toEqual(['kept', 2])
})

test('page counts are kept for the books and layouts used last, and for this build only', async ({ context }) => {
  const page = await tab(context)
  expect(await page.evaluate(async () => {
    const store = window.harness.store!
    const repository = 'reader/library@main'
    await store.useRepository(repository)
    const put = (book: string, layout: string, stamp = 'now') => store.putPageCounts(repository, book, stamp, { layout, counts: [[0, 3]] })
    const layouts = async (book: string, stamp = 'now') => (await store.pageCounts(book, stamp)).map(({ layout }) => layout)
    for (const layout of ['a', 'b', 'c', 'd', 'a', 'e']) await put('one', layout)
    const kept = await layouts('one')
    const other = await layouts('one', 'later')
    for (let index = 0; index < 50; index++) await put(`book ${index}`, 'a')
    const crowded = [await layouts('one'), await layouts('book 0')]
    await put('new', 'a', 'later')
    const updated = await layouts('book 49')
    const refused = await store.putPageCounts('another', 'one', 'now', { layout: 'a', counts: [] }).then(() => false, () => true)
    await store.useRepository('another')
    return [kept, other, ...crowded, updated, refused, await layouts('new', 'later')]
  })).toEqual([['e', 'a', 'd', 'c'], [], [], ['a'], [], true, []])
})
