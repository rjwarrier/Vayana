import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { FakeGitHub } from '../fake-github.ts'
import { epub, pdf } from './books.ts'
import { openLibrary, publish, ready, upload } from './connected.ts'

// What an iPad has and this browser does not is put in its place. Safari itself has to be tried on a device.
let fake: FakeGitHub
let port: string
test.beforeEach(async () => {
  fake = new FakeGitHub()
  port = new URL(await fake.start()).port
})
test.afterEach(() => fake.stop())

const page = '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body><p id="p">One two three four five six seven.</p></body></html>'

async function onIPad(context: BrowserContext, standalone = false): Promise<Page> {
  return openLibrary(context, port, false, async tab => {
    await tab.addInitScript(standalone => {
      Object.defineProperty(navigator, 'standalone', { value: standalone })
      Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 })
      const badge = (value: number) => { document.documentElement.dataset.badge = String(value); return Promise.resolve() }
      Object.assign(navigator, { setAppBadge: badge, clearAppBadge: () => badge(0) })
      if ('Notification' in window) Notification.requestPermission = async () => localStorage.getItem('refuse') ? 'denied' : 'granted'
    }, standalone)
  })
}
/** As env(safe-area-inset-…) gives them there. */
const insets = (tab: Page, [top, right, bottom, left]: number[]) =>
  tab.addStyleTag({ content: `:root { --safe-top: ${top}px !important; --safe-right: ${right}px !important; --safe-bottom: ${bottom}px !important; --safe-left: ${left}px !important }` })
const book = async (content: Buffer, format = 'EPUB') =>
  publish(fake, 'books', { books: [{ syncId: 'b', title: 'A book', format, createdAt: 1, fileHash: 'hash-b', fileAsset: await upload(fake, content) }] })
async function read(tab: Page): Promise<void> {
  await tab.evaluate(() => { location.hash = '/read/b' })
  await ready(tab)
  await expect(tab.locator('.foot p')).toContainText('%')
}

test('nothing lies under the clock, the notch or the home indicator', async ({ context }) => {
  await book(epub(['one.xhtml', 'two.xhtml'], { 'one.xhtml': page, 'two.xhtml': page }))
  const tab = await onIPad(context, true)
  await expect(tab.locator('meta[name=viewport]')).toHaveAttribute('content', /viewport-fit=cover/)
  for (const size of [{ width: 1194, height: 834 }, { width: 390, height: 844 }]) {
    await tab.setViewportSize(size)
    await tab.evaluate(() => { location.hash = '/' })
    await insets(tab, [40, 30, 20, 30])
    const heading = (await tab.getByRole('heading', { level: 1, name: 'Desk' }).boundingBox())!
    expect(heading.y).toBeGreaterThanOrEqual(40)
    for (const link of await tab.getByRole('navigation').getByRole('link').all()) {
      const box = (await link.boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(30)
      expect(box.y).toBeGreaterThanOrEqual(40)
      expect(box.y + box.height).toBeLessThanOrEqual(size.height - 20)
    }
    // Scrolled text does not show through behind the clock.
    expect(await tab.evaluate(() => {
      const { height, backgroundColor, position } = getComputedStyle(document.body, '::before')
      return [height, position, backgroundColor === getComputedStyle(document.body).backgroundColor && !/, 0\)$/.test(backgroundColor)]
    })).toEqual(['40px', 'fixed', true])
    await tab.evaluate(() => { location.hash = '/books' })
    expect(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await read(tab)
    const stage = (await tab.locator('.stage').boundingBox())!
    expect([stage.x, stage.y]).toEqual([30, 40])
    expect(stage.y + stage.height).toBe(size.height - 20)
    // Whatever floats over the book is inside too; the tint for the night goes over all of the screen.
    expect(await tab.evaluate(() => [...document.querySelectorAll('.reader *')].filter(element => {
      const { position } = getComputedStyle(element)
      if (position !== 'absolute' && position !== 'fixed' || element.matches('.unseen, .warm') || !element.checkVisibility()) return false
      const box = element.getBoundingClientRect()
      return box.width > 0 && (box.top < 39 || box.left < 29 || box.right > innerWidth - 29 || box.bottom > innerHeight - 19)
    }).map(element => element.className))).toEqual([])
    expect(await tab.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(true)
    // The colour of the page goes on behind the clock.
    expect(await tab.evaluate(() => getComputedStyle(document.body).backgroundColor === getComputedStyle(document.querySelector('.reader')!).backgroundColor)).toBe(true)
  }
  await tab.setViewportSize({ width: 1194, height: 834 })
  for (const path of ['/books', '/notebook', '/settings/theme']) {
    await tab.evaluate(path => { location.hash = path }, path)
    if (await tab.locator('main.full').count()) expect(await tab.evaluate(() => document.documentElement.scrollHeight <= innerHeight), path).toBe(true)
  }
  await expect(tab.locator('main.full')).toHaveCount(1)
  await tab.evaluate(() => { location.hash = '/' })
  await expect.poll(() => tab.evaluate(() => document.body.style.background)).toBe('')
})

test('Safari says how to put Vayana on the Home Screen, until it is told not to', async ({ context }) => {
  const tab = await onIPad(context)
  const hint = tab.getByRole('region', { name: 'Put Vayana on your Home Screen' })
  await expect(hint).toContainText('connect it to your library once more')
  await expect.poll(() => tab.locator('link[rel=apple-touch-startup-image]').count(), { timeout: 10_000 }).toBe(4)
  expect(await tab.evaluate(async () => Promise.all([...document.querySelectorAll<HTMLLinkElement>('link[rel=apple-touch-startup-image]')].map(async ({ href, media }) => {
    const image = new Image()
    image.src = href
    await image.decode()
    return (image.width > image.height) === media.includes('landscape') && Math.max(image.width, image.height) === Math.round(Math.max(screen.width, screen.height) * devicePixelRatio)
  })))).toEqual([true, true, true, true])
  await hint.getByRole('button', { name: 'Not now' }).click()
  await expect(hint).toHaveCount(0)
  await tab.evaluate(() => { location.hash = '/books' })
  await tab.evaluate(() => { location.hash = '/' })
  await expect(hint).toHaveCount(0)
})

test('the app on the Home Screen, and other browsers, have no such hint', async ({ context }) => {
  const installed = await onIPad(context, true)
  await expect(installed.getByText('Put Vayana on your Home Screen')).toHaveCount(0)
})

test('the icon has the number of due flashcards once that is allowed', async ({ context }) => {
  await publish(fake, 'vocabularyCards', { vocabularyCards: ['one', 'two'].map((word, index) => ({ syncId: word, word, createdAt: 1, dueAt: index ? 9e12 : 1, updatedAt: 1 })) })
  const tab = await onIPad(context, true)
  const badge = tab.locator('html')
  await tab.evaluate(() => { location.hash = '/settings/theme' })
  const toggle = tab.getByRole('switch', { name: /Due flashcards on the app icon/ })
  await tab.evaluate(() => localStorage.setItem('refuse', 'yes'))
  await toggle.click()
  await expect(tab.getByText('Notifications are not allowed')).toBeVisible()
  await expect(toggle).not.toBeChecked()
  await tab.evaluate(() => localStorage.removeItem('refuse'))
  await toggle.click()
  await expect(toggle).toBeChecked()
  await expect(badge).toHaveAttribute('data-badge', '1')
  await toggle.click()
  await expect(badge).toHaveAttribute('data-badge', '0')
})

test('a pencil highlights the words it goes over, and a finger does not', async ({ context }) => {
  await book(epub(['one.xhtml'], { 'one.xhtml': page }))
  const tab = await onIPad(context, true)
  await read(tab)
  const section = tab.frames().find(frame => frame.url().startsWith('blob:'))!
  const draw = (pointerType: string) => section.locator('#p').evaluate(async (element, pointerType) => {
    const text = element.firstChild as Text
    const at = (offset: number) => {
      const range = document.createRange()
      range.setStart(text, offset)
      range.setEnd(text, offset + 1)
      const { left, top, height } = range.getBoundingClientRect()
      return { clientX: left + 1, clientY: top + height / 2 }
    }
    const send = (type: string, place: { clientX: number; clientY: number }) => {
      const touch = new Touch({ identifier: 1, target: element, ...place })
      return element.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, changedTouches: [touch], touches: type === 'touchend' ? [] : [touch] }))
    }
    const pointer = (type: string, place: object) => element.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType, ...place }))
    pointer('pointerdown', at(4))
    send('touchstart', at(4))
    // The hand comes to rest on the screen as well.
    const palm = new Touch({ identifier: 2, target: element, clientX: 5, clientY: 500 })
    if (pointerType === 'pen') pointer('pointerdown', { pointerType: 'touch' })
    for (const type of ['touchstart', 'touchmove']) if (pointerType === 'pen') element.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, changedTouches: [Object.defineProperty(palm, 'touchType', { value: 'direct', configurable: true })] }))
    const ordinary = [6, 9, 13].map(offset => send('touchmove', at(offset)))
    await new Promise(resolve => setTimeout(resolve, 50))
    const selected = String(document.getSelection())
    pointer('pointerup', at(13))
    send('touchend', at(13))
    return { selected, ordinary }
  }, pointerType)
  expect((await draw('pen')).selected).toBe('two three')
  const highlights = () => tab.evaluate(() => {
    const view = document.querySelector('iframe')!.contentDocument!.querySelector('foliate-view') as unknown as { renderer: { getContents(): { overlayer?: { element: SVGElement } }[] } }
    return view.renderer.getContents().reduce((count, { overlayer }) => count + (overlayer?.element.childElementCount ?? 0), 0)
  })
  await expect.poll(highlights).toBe(1)
  await expect(tab.getByRole('toolbar', { name: 'Selected text' })).toHaveCount(0)
  expect((await draw('touch')).selected).toBe('')
  await tab.waitForTimeout(800)
  expect(await highlights()).toBe(1)
})

test('the contents can be beside the book, and follow the reading', async ({ context }) => {
  await book(epub(['one.xhtml', 'two.xhtml'], { 'one.xhtml': page, 'two.xhtml': page }))
  const tab = await onIPad(context, true)
  await tab.setViewportSize({ width: 1194, height: 834 })
  await read(tab)
  const list = tab.getByRole('complementary')
  await list.getByRole('button', { name: 'Contents', exact: true }).click()
  await expect(list.getByRole('button', { name: 'Notes', exact: true })).toHaveAttribute('aria-pressed', 'false')
  await expect(tab.getByRole('complementary', { name: 'Contents' })).toBeVisible()
  await tab.reload()
  await expect.poll(() => tab.evaluate(() => localStorage.getItem('vayana.reader.side'))).toBe('contents')
})

test('a PDF draws only one page ahead where memory is short', async ({ context }) => {
  await book(pdf(6), 'PDF')
  const tab = await onIPad(context, true)
  await read(tab)
  const limits = () => tab.evaluate(() => document.querySelector('iframe')!.contentWindow!.VayanaPdfLimits?.pagesAhead)
  expect(await limits()).toBe(1)
  for (let turn = 0; turn < 4; turn++) {
    await tab.keyboard.press('ArrowRight')
    await expect(tab.locator('.foot p')).toContainText(`${turn + 2} `)
  }
  // The page on the screen has its picture, though those turned away from were emptied.
  await expect.poll(() => tab.evaluate(() => {
    const view = document.querySelector('iframe')!.contentDocument!.querySelector('foliate-view') as unknown as { renderer: { getContents(): { doc: Document }[] } }
    return view.renderer.getContents().map(({ doc }) => (doc.querySelector<HTMLCanvasElement>('#canvas canvas')?.width ?? 0) > 0).every(Boolean)
  })).toBe(true)
})
