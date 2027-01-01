import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import type { ReaderEvents } from '../../src/reader/engine.ts'
import { epub, pdf } from './books.ts'

const sample = new URL('../../../baselineprofile/src/main/assets/profile-sample.epub', import.meta.url)

async function open(page: Page, name: string, body: Buffer, cfi: string | null = null) {
  await page.route(`**/${name}`, route => route.fulfill({ body }))
  await page.goto('/tests/browser/harness.html')
  return page.evaluate(([url, at]) => window.harness.open(url!, at), [`/${name}`, cfi] as const)
}
const relocations = (page: Page) => page.evaluate(() =>
  window.harness.events.filter(event => event.type === 'relocate').map(event => event.payload)) as
  Promise<ReaderEvents['relocate'][]>
const lastCfi = async (page: Page) => (await relocations(page)).at(-1)?.cfi

test('opens an EPUB, turns pages and resumes at the same place', async ({ page }) => {
  const opened = await open(page, 'sample.epub', await readFile(sample))
  expect(opened.toc.length).toBeGreaterThan(0)
  await expect.poll(() => lastCfi(page)).toMatch(/^epubcfi\(/)
  const start = await lastCfi(page)
  for (let turn = 0; turn < 3; turn++) {
    const before = await lastCfi(page)
    await page.evaluate(() => window.harness.host!.engine.next())
    await expect.poll(() => lastCfi(page)).not.toBe(before)
  }
  await page.waitForTimeout(500)
  const place = (await relocations(page)).at(-1)!
  expect(place.cfi).not.toBe(start)

  await page.evaluate(cfi => window.harness.open('/sample.epub', cfi), place.cfi)
  await expect.poll(async () => (await relocations(page)).at(-1)?.fraction).toBeCloseTo(place.fraction, 3)
})

test('selected text is reported and a highlight is drawn on it', async ({ page }) => {
  await open(page, 'sample.epub', await readFile(sample))
  await expect.poll(() => lastCfi(page)).toMatch(/^epubcfi\(/)
  const section = page.frames().find(frame => frame.url().startsWith('blob:'))!
  // The frame clips to the visible column, so take a paragraph that is on the screen.
  const box = await section.locator('p').first().boundingBox()
  await page.mouse.move(box!.x + 5, box!.y + 12)
  await page.mouse.down()
  await page.mouse.move(box!.x + 160, box!.y + 12, { steps: 8 })
  await page.mouse.up()
  const selection = () => page.evaluate(() => window.harness.events
    .filter(event => event.type === 'selection').at(-1)?.payload) as Promise<{ cfi?: string; selectedText?: string } | undefined>
  await expect.poll(async () => (await selection())?.selectedText?.length ?? 0).toBeGreaterThan(3)
  const { cfi, selectedText } = (await selection())!
  await page.evaluate(([value, text]) => window.harness.host!.engine.renderAnnotations([
    { id: 'a1', value: value!, type: 'highlight', editable: true, color: '#ffcc00', popular: false, note: null, text: text! },
  ]), [cfi, selectedText] as const)
  const drawn = () => page.evaluate(() => {
    const view = window.harness.host!.frame.contentDocument!.querySelector('foliate-view') as unknown as
      { renderer: { getContents(): { overlayer?: { element: SVGElement } }[] } }
    return view.renderer.getContents().reduce((count, { overlayer }) => count + (overlayer?.element.childElementCount ?? 0), 0)
  })
  await expect.poll(drawn).toBeGreaterThan(0)
})

test('opens a PDF and turns pages', async ({ page }) => {
  await open(page, 'sample.pdf', pdf(12))
  await expect.poll(async () => (await relocations(page)).at(-1)?.totalPages).toBe(12)
  await page.evaluate(() => window.harness.host!.engine.next())
  await expect.poll(async () => (await relocations(page)).at(-1)?.currentPage).toBeGreaterThan(1)
})

test('opens a 60 MB book', async ({ page }) => {
  const chapter = `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body>${'<p>Some words to read here.</p>'.repeat(300)}</body></html>`
  await open(page, 'large.epub', epub(['one.xhtml', 'two.xhtml'],
    { 'one.xhtml': chapter, 'two.xhtml': chapter, 'large.bin': Buffer.alloc(58 * 1024 * 1024, 7) }))
  await expect.poll(() => lastCfi(page)).toMatch(/^epubcfi\(/)
})

test('a file that is not a book says so', async ({ page }) => {
  await expect(open(page, 'broken.epub', Buffer.from('not a book'))).rejects.toThrow()
})

test('the words at the top of the page stay on the screen when the window changes size', async ({ page }) => {
  const chapter = `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body>${Array.from({ length: 200 }, (_, n) =>
    `<p>${`Paragraph ${n} has some words. `.repeat(n % 7 + 1)}</p>`).join('')}</body></html>`
  await open(page, 'resize.epub', epub(['one.xhtml'], { 'one.xhtml': chapter }))
  await expect.poll(() => lastCfi(page)).toMatch(/^epubcfi\(/)
  /** Where the place [cfi] starts is on the screen, from 0 (left) to 1 (right). */
  const shownAt = (cfi: string) => page.evaluate(cfi => {
    const { view } = window.harness.host! as unknown as { view: { resolveCFI(cfi: string): { anchor(doc: Document): Range }; renderer: { getContents(): { doc: Document }[] } } }
    const { doc } = view.renderer.getContents()[0]!
    const range = view.resolveCFI(cfi).anchor(doc)
    range.setEnd(range.startContainer, Math.min(range.startOffset + 1, range.startContainer.textContent!.length))
    const box = range.getBoundingClientRect()
    return (doc.defaultView!.frameElement!.getBoundingClientRect().left + box.left + box.width / 2) / innerWidth
  }, cfi)
  for (let turn = 0; turn < 3; turn++) {
    const before = await lastCfi(page)
    await page.evaluate(() => window.harness.host!.engine.next())
    await expect.poll(() => lastCfi(page)).not.toBe(before)
    await page.waitForTimeout(400)
    const top = (await lastCfi(page))!
    for (const size of [{ width: 420, height: 800 }, { width: 760, height: 500 }, { width: 1000, height: 700 }]) {
      await page.setViewportSize(size)
      await page.waitForTimeout(400)
      const at = await shownAt(top)
      expect(at > 0 && at < 1, `turn ${turn}, ${size.width} wide: ${at}`).toBe(true)
    }
  }
})

test('a highlight that this copy has no place for does not keep the others from being drawn', async ({ page }) => {
  await open(page, 'sample.epub', await readFile(sample))
  await expect.poll(() => lastCfi(page)).toMatch(/^epubcfi\(/)
  await page.evaluate(cfi => window.harness.host!.engine.renderAnnotations(['x', cfi!].map((value, n) =>
    ({ id: `a${n}`, value, type: 'highlight', editable: true, color: '#ffcc00', popular: false, note: null, text: 'x' }))), await lastCfi(page))
  await expect.poll(() => page.evaluate(() => {
    const { view } = window.harness.host! as unknown as { view: { renderer: { getContents(): { overlayer?: { element: SVGElement } }[] } } }
    return view.renderer.getContents().reduce((count, { overlayer }) => count + (overlayer?.element.childElementCount ?? 0), 0)
  })).toBeGreaterThan(0)
})
