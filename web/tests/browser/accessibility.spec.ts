import { expect, test, type Page } from '@playwright/test'
import { FakeGitHub } from '../fake-github.ts'
import { epub } from './books.ts'
import { openLibrary, publish, upload, ready, tool } from './connected.ts'

let fake: FakeGitHub
let port: string

test.beforeEach(async () => {
  fake = new FakeGitHub()
  port = new URL(await fake.start()).port
  const chapter = '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body><p>A quiet morning.</p></body></html>'
  await publish(fake, 'books', { books: [{
    syncId: 'b', fileHash: 'hash-b', title: 'A book', author: 'Someone', format: 'EPUB', createdAt: 1, tagsCsv: 'one, two', rating: 4,
    readingPercent: 0.4, totalReadingSeconds: 900, lastReadAt: 5, fileAsset: await upload(fake, epub(['one.xhtml'], { 'one.xhtml': chapter })),
  }, { syncId: 'p', fileHash: 'physical:p', title: 'A printed book', format: 'PHYSICAL', createdAt: 1, updatedAt: 1, pageEstimate: 200, physicalOwnership: 'BORROWED', borrowReturnAt: 1_780_000_000_000 }, { syncId: 'gone', title: 'A deleted book', format: 'EPUB', createdAt: 1, isDeleted: true, deletionUpdatedAt: 5 }] })
  await publish(fake, 'shelves', { shelves: [{ syncId: 's', name: 'Holiday', createdAt: 1, updatedAt: 1 }] })
  await publish(fake, 'annotations', { annotations: [{
    syncId: 'a', bookSyncId: 'b', type: 'HIGHLIGHT', colorKey: 'yellow', locator: 'epubcfi(/6/2!/4/2/1:0)', selectedText: 'A quiet morning', createdAt: 1, updatedAt: 1,
  }] })
  const now = Date.now()
  await publish(fake, 'reading-sessions', { readingSessions: [
    { syncId: 's', bookSyncId: 'b', startedAt: 1, endedAt: 900_001, durationSeconds: 900 }, { syncId: 't', bookSyncId: 'p', startedAt: now - 900_000, endedAt: now, durationSeconds: 900 },
  ] })
  await publish(fake, 'word-lookup-counters', { wordLookupCounters: [{ word: 'quiet', writerOrigin: 'Phone', count: 2, lastLookedUpAt: 5 }] })
})
test.afterEach(() => fake.stop())

/** What is wrong with the page as it is now, in words. Checks what is on the screen: names, order, size and contrast. */
const faults = (page: Page) => page.evaluate(() => {
  const found: string[] = []
  const dialog = document.querySelector('dialog[open]')
  const root = dialog ?? document.body
  const all = [...root.querySelectorAll<HTMLElement>('*')].filter(element => element.checkVisibility({ visibilityProperty: true }))
  const what = (element: Element) => `<${element.localName}> ${(element.textContent || element.getAttribute('aria-label') || element.id).trim().slice(0, 40)}`
  const label = (element: HTMLElement) => element.getAttribute('aria-label') ||
    (element.getAttribute('aria-labelledby') ?? '').split(' ').map(id => document.getElementById(id)?.textContent).join('') ||
    ('labels' in element && [...(element as HTMLInputElement).labels ?? []].map(({ textContent }) => textContent).join('')) || element.title ||
    (element.matches('input, select') ? '' : element.textContent)

  const headings = all.filter(element => /^h\d$/.test(element.localName)).map(element => Number(element.localName[1]))
  if (!dialog && headings.filter(level => level === 1).length !== 1) found.push(`headings: ${headings}`)
  headings.forEach((level, index) => { if (index && level > headings[index - 1]! + 1) found.push(`heading level skipped: ${headings}`) })
  if (!dialog && document.querySelectorAll('main').length !== 1) found.push('not one <main>')
  if (!document.documentElement.lang) found.push('no language')
  const ids = [...document.querySelectorAll('[id]')].map(({ id }) => id)
  ids.forEach((id, index) => { if (ids.indexOf(id) !== index) found.push(`id used twice: ${id}`) })

  // Colours are painted, so that light-dark() and color-mix() come out as they are seen.
  const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
  const paint = (colors: string[]) => {
    canvas.clearRect(0, 0, 1, 1)
    for (const color of colors) {
      canvas.fillStyle = color
      canvas.fillRect(0, 0, 1, 1)
    }
    return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3)
  }
  const light = (rgb: number[]) => {
    const [r, g, b] = rgb.map(value => value / 255).map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
  }
  for (const element of all) {
    if (element.matches('a[href], button, input, select, summary, dialog, iframe') && !element.closest('[aria-hidden=true]')) {
      if (!label(element)?.trim()) found.push(`no name: ${element.outerHTML.slice(0, 120)}`)
      const { width, height } = element.getBoundingClientRect()
      if (!element.closest('p, label, td, dd, .check') && element.localName !== 'iframe' && (width < 24 || height < 24)) found.push(`too small: ${what(element)} ${width}x${height}`)
    }
    if (element.tabIndex > 0) found.push(`tabindex: ${what(element)}`)
    if (element.localName === 'img' && !element.hasAttribute('alt')) found.push('image without alt')
    const own = [...element.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent!.trim())
    // Transparent words are only there for screen readers.
    if (!own || element.closest(':disabled, .cover, option') || /, 0\)$/.test(getComputedStyle(element).color)) continue
    const behind: string[] = []
    for (let up: Element | null = element; up; up = up.parentElement) behind.unshift(getComputedStyle(up).backgroundColor)
    behind.unshift(getComputedStyle(document.documentElement).colorScheme.includes('dark') && matchMedia('(prefers-color-scheme: dark)').matches ? 'black' : 'white')
    const [one, two] = [light(paint(behind)), light(paint([...behind, getComputedStyle(element).color]))].sort((a, b) => b - a)
    const contrast = (one! + 0.05) / (two! + 0.05)
    if (contrast < 4.5) found.push(`contrast ${contrast.toFixed(2)}: ${what(element)}`)
  }
  if (document.documentElement.scrollWidth > innerWidth) found.push(`wider than the window: ${document.documentElement.scrollWidth}`)
  return found
})

for (const scheme of ['light', 'dark'] as const) {
  test(`every screen has names, order, size and contrast, ${scheme}`, async ({ context }) => {
    test.setTimeout(90_000)
    const page = await openLibrary(context, port, false, async page => {
      await page.emulateMedia({ colorScheme: scheme })
      await page.goto(`/tests/browser/app.html?${port}`)
      await expect(page.getByRole('heading', { name: 'Welcome to Vayana' })).toBeFocused()
      expect(await faults(page), 'welcome').toEqual([])
      await page.getByRole('button', { name: 'Connect my library' }).click()
      await expect(page.getByRole('button', { name: 'Connect', exact: true })).toBeVisible()
      expect(await faults(page), 'connect').toEqual([])
      await page.getByLabel('By hand').check()
      expect(await faults(page), 'connect by hand').toEqual([])
    })
    for (const width of [1280, 1000, 320]) {
      await page.setViewportSize({ width, height: 700 })
      for (const path of ['/', '/books', '/book/b', '/shelves', '/notebook', '/statistics', '/year', '/highlights', '/lookups', '/words', '/settings', '/settings/connection', '/settings/storage', '/settings/about', '/settings/sync', '/notebook/b', '/deleted', '/add', '/add/offline', '/book/p', '/book/none', '/find', '/settings/theme', '/settings/dictionary']) {
        await page.evaluate(path => { location.hash = path }, path)
        await expect(page.locator(path === '/find' ? 'input[type=search]' : 'h1')).toBeFocused()
        expect(await faults(page), `${path} at ${width}`).toEqual([])
      }
    }
    for (const color of ['blue', 'violet', 'rose', 'amber', 'green', 'graphite']) {
      await page.evaluate(color => { document.documentElement.dataset.color = color }, color)
      for (const path of ['/', '/books', '/book/b', '/statistics', '/settings/theme']) {
        await page.evaluate(path => { location.hash = path }, path)
        await expect(page.locator('h1')).toBeFocused()
        expect(await faults(page), `${path} in ${color}`).toEqual([])
      }
    }
    await page.evaluate(() => { document.documentElement.dataset.color = 'teal' })
    await page.evaluate(() => { location.hash = '/words' })
    await page.getByRole('button', { name: 'Show the definition' }).click()
    expect(await faults(page), 'a word').toEqual([])
    await page.getByRole('button', { name: 'Delete word' }).click()
    expect(await faults(page), 'deleting a word').toEqual([])
    await page.keyboard.press('Escape')
    const press = (name: string) => page.getByRole('button', { name, exact: true }).first().click()
    for (const [path, ...names] of [['/book/b', 'Shelves', 'Edit details', 'Change cover', 'Delete', 'Edit', 'Share'], ['/book/p', 'Pages and dates', 'Add session manually', 'Add a passage'], ['/year', 'Share image'], ['/shelves', 'New shelf', 'Edit Holiday'], ['/notebook/b', 'Edit']]) {
      await page.evaluate(path => { location.hash = path! }, path)
      for (const name of names) {
        await press(name)
        await expect(page.getByRole('dialog')).toBeVisible()
        expect(await faults(page), `${path}, ${name}`).toEqual([])
        await page.keyboard.press('Escape')
        await expect(page.getByRole('dialog')).toHaveCount(0)
      }
    }
    await page.evaluate(() => { location.hash = '/' })
    for (const name of ['Add book', 'Today\'s sessions', 'More options for A book']) {
      await press(name)
      expect(await faults(page), name).toEqual([])
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog')).toHaveCount(0)
    }
    for (const chart of ['Bars', 'Heatmap']) {
      await page.getByRole('button', { name: /Switch chart view/ }).click()
      expect(await faults(page), chart).toEqual([])
    }
    await page.evaluate(() => { location.hash = '/add' })
    await page.getByLabel('EPUB or PDF files').setInputFiles({ name: 'New.epub', mimeType: '', buffer: epub(['one.xhtml'], { 'one.xhtml': '<p/>' }) })
    await expect(page.getByLabel('Title')).toHaveValue('Test book')
    expect(await faults(page), 'adding a book').toEqual([])
    await page.evaluate(() => { location.hash = '/books' })
    await press('Select books')
    await page.getByRole('checkbox', { name: 'A book' }).check()
    expect(await faults(page), 'selecting').toEqual([])
    for (const name of ['Put on a shelf', 'Add tags', 'Set status', 'Delete']) {
      await press(name)
      expect(await faults(page), name).toEqual([])
      await page.keyboard.press('Escape')
    }
    await page.evaluate(() => { location.hash = '/settings/connection' })
    await page.getByRole('button', { name: 'Disconnect' }).click()
    expect(await faults(page), 'disconnect').toEqual([])
    await page.keyboard.press('Escape')
    await page.evaluate(() => { location.hash = '/read/b' })
    await ready(page)
    expect(await faults(page), 'reader').toEqual([])
    await tool(page, 'Read aloud')
    await expect(page.getByRole('group', { name: 'Read aloud' })).toBeVisible()
    expect(await faults(page), 'reading aloud').toEqual([])
    await page.getByRole('group', { name: 'Read aloud' }).getByText('More', { exact: true }).click()
    expect(await faults(page), 'more for reading aloud').toEqual([])
    await page.getByRole('button', { name: 'Pronunciations for this book' }).click()
    expect(await faults(page), 'pronunciations').toEqual([])
    await page.keyboard.press('Escape')
    await page.getByRole('group', { name: 'Read aloud' }).getByRole('button', { name: /Stop|Close/ }).click()
    for (const name of ['Contents', 'Search', 'Bookmarks', 'Style', 'Notes', 'Progress', 'Words in this chapter', 'Reading journal']) {
      await tool(page, name)
      expect(await faults(page), name).toEqual([])
      await page.keyboard.press('Escape')
    }
  })
}

test('from the library into a book and back with only the keyboard', async ({ context, browserName }) => {
  const page = await openLibrary(context, port)
  const reach = async (name: string) => {
    // Whether Tab goes to links is a setting of Safari, which this WebKit has turned off.
    if (browserName === 'webkit') return page.getByRole('link', { name }).last().focus()
    for (let count = 0; count < 40; count++) {
      await page.keyboard.press('Tab')
      const focused = page.locator(':focus')
      if (await focused.count() && await focused.evaluate(element => element.localName !== 'select') && ((await focused.getAttribute('aria-label')) ?? await focused.innerText()).includes(name)) {
        expect(await focused.evaluate(element => getComputedStyle(element).outlineStyle), name).not.toBe('none')
        return
      }
    }
    throw new Error(`Tab does not reach ${name}`)
  }
  await reach('Books')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1, name: 'Books' })).toBeFocused()
  await reach('A book')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1, name: 'A book' })).toBeFocused()
  await reach('Read')
  await page.keyboard.press('Enter')
  await ready(page)
  await page.keyboard.press('t')
  await expect(page.getByRole('dialog', { name: 'Contents' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { level: 1, name: 'A book' })).toBeFocused()
})

test('a library without sync has no faults either', async ({ context }) => {
  const page = await context.newPage()
  await page.goto(`/tests/browser/app.html?${port}`)
  await page.getByRole('button', { name: 'Start without sync' }).click()
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 700 })
    for (const path of ['/books', '/', '/settings', '/settings/connection', '/settings/storage']) {
      await page.evaluate(path => { location.hash = path }, path)
      await expect(page.locator('h1').first()).toBeVisible()
      await page.waitForTimeout(300)
      expect(await faults(page), `${path} at ${width}`).toEqual([])
    }
  }
})

test('nothing moves when the user asks for less motion', async ({ context }) => {
  const page = await openLibrary(context, port, false, page => page.emulateMedia({ reducedMotion: 'reduce' }))
  await page.evaluate(() => { location.hash = '/read/b' })
  await ready(page)
  await tool(page, 'Contents')
  // What is left only fades: everything is at its place from the first moment.
  await page.evaluate(() => { location.hash = '/statistics' })
  await expect(page.locator('h1')).toBeFocused()
  expect(await page.evaluate(() => {
    const animations = document.getAnimations()
    const places = () => JSON.stringify(animations.map(({ effect }) => (effect as KeyframeEffect).target!.getBoundingClientRect()))
    for (const animation of animations) {
      animation.pause()
      animation.currentTime = 0
    }
    const first = places()
    for (const animation of animations) animation.finish()
    return [animations.length > 0, first === places()]
  })).toEqual([true, true])
})
