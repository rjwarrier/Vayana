import { expect, test, type Page } from '@playwright/test'
import { hostileBook, Probes } from './books.ts'

const script = (body: string) => ({ contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body })

/** Reads the hostile book from cover to cover and returns the probes that ran. */
async function readHostileBook(page: Page, protection: { policy: boolean; removal: boolean }) {
  const remote: string[] = []
  await page.route('https://third-party.invalid/**', route => {
    remote.push(route.request().url())
    return route.fulfill(script(`(top.ran=top.ran||[]).push('third-party')`))
  })
  await page.route('**/probe/own.js', route => route.fulfill(script(`(top.ran=top.ran||[]).push('own')`)))
  await page.route('**/hostile.epub', route => route.fulfill({ body: hostileBook() }))
  if (!protection.policy) {
    await page.route('**/*.html', async route => {
      const response = await route.fetch()
      const headers = response.headers()
      delete headers['content-security-policy']
      await route.fulfill({ response, headers })
    })
  }
  if (!protection.removal) {
    await page.route('**/engine/bridge.js', route => route.fulfill(script(`
      AndroidBridge.registerResource = (type, data) =>
        URL.createObjectURL(new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], { type }))
      await import('./bridge.js?real')`)))
  }
  await page.goto('/tests/browser/harness.html')
  await page.evaluate(() => window.harness.open('/hostile.epub'))
  await page.evaluate(async () => {
    const view = window.harness.host!.frame.contentDocument!.querySelector('foliate-view') as unknown as {
      goTo(index: number): Promise<void>
      renderer: { getContents(): { doc: Document }[] }
    }
    const settle = () => new Promise(resolve => setTimeout(resolve, 600))
    for (const chapter of [1, 3, 0]) {
      await view.goTo(chapter)
      await settle()
    }
    // Clicked by script and without the reader's own link handling, which would stop it.
    const link = view.renderer.getContents()[0]!.doc.getElementById('link') as HTMLAnchorElement
    link.addEventListener('click', event => event.stopImmediatePropagation(), { capture: true, once: true })
    link.click()
    await settle()
    // Last and not awaited: the engine loads a chapter that is a bare SVG file, then cannot lay it out or leave it.
    void view.goTo(2)
    await settle()
    if (view.renderer.getContents()[0]!.doc.documentElement.localName !== 'svg') throw new Error('The SVG was not loaded')
  })
  const ran = await page.evaluate(() => (window as unknown as { ran?: string[] }).ran ?? [])
  return { ran: [...new Set(ran)].sort(), remote }
}

test('a hostile book runs nothing and contacts nobody', async ({ page }) => {
  expect(await readHostileBook(page, { policy: true, removal: true })).toEqual({ ran: [], remote: [] })
})

test('removing active content is enough without the policy', async ({ page }) => {
  expect((await readHostileBook(page, { policy: false, removal: true })).ran).toEqual([])
})

test('control: without protection the same book does run', async ({ page, browserName }) => {
  const { ran, remote } = await readHostileBook(page, { policy: false, removal: false })
  // Firefox does not follow this javascript: link here even unprotected, so there the probe proves nothing.
  expect(ran).toEqual(Probes.filter(probe => browserName !== 'firefox' || probe !== 'link').sort())
  expect(remote.some(url => url.endsWith('pixel.png'))).toBe(true)
})
