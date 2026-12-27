import { expect, test } from '@playwright/test'
import { FakeGitHub } from '../fake-github.ts'
import { epub } from './books.ts'
import { openLibrary, publish, ready, tool, upload } from './connected.ts'

let fake: FakeGitHub
let port: string
test.beforeEach(async () => {
  fake = new FakeGitHub()
  port = new URL(await fake.start()).port
})
test.afterEach(() => fake.stop())

test('the app changes its language at once, keeps it, and changes back', async ({ context }) => {
  const page = await openLibrary(context, port, true)
  await page.evaluate(() => { location.hash = '/settings/language' })
  await page.getByLabel('App language').selectOption('Deutsch')
  await expect(page.getByRole('heading', { level: 1, name: 'App-Sprache' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'de')
  await page.reload()
  await page.getByRole('link', { name: 'Bücher', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Bücher' })).toBeVisible()
  // Longer words must fit too.
  await page.setViewportSize({ width: 320, height: 700 })
  for (const code of ['de', 'es', 'fr', 'it', 'ml', 'pt', 'ru', 'ta', 'en']) {
    await page.evaluate(() => { location.hash = '/settings/language' })
    await page.locator('#language').selectOption(code)
    await expect(page.locator('html')).toHaveAttribute('lang', code)
    for (const path of ['/', '/books', '/book/reading', '/shelves', '/notebook', '/statistics', '/year', '/highlights', '/lookups', '/words', '/settings', '/settings/connection', '/settings/about', '/settings/sync', '/notebook/reading', '/deleted', '/find', '/settings/theme', '/add']) {
      await page.evaluate(path => { location.hash = path }, path)
      await expect(page.locator(path === '/find' ? 'input[type=search]' : 'h1')).toBeFocused()
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${path} in ${code}`).toBeLessThanOrEqual(320)
    }
  }
  await expect(page.getByRole('link', { name: 'Settings', exact: true })).toBeVisible()
})

test('the reader has room for the words of every language on a small phone', async ({ context }) => {
  const chapter = `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body>${'<p>Some words to read on this page.</p>'.repeat(400)}</body></html>`
  await publish(fake, 'books', { books: [{ syncId: 'b', title: 'A book', format: 'EPUB', createdAt: 1, fileAsset: await upload(fake, epub(['one.xhtml'], { 'one.xhtml': chapter })) }] })
  const page = await openLibrary(context, port)
  await page.setViewportSize({ width: 320, height: 640 })
  const settings = page.locator('.signs .open')
  for (const code of ['de', 'es', 'fr', 'it', 'ml', 'pt', 'ru', 'ta', 'en']) {
    await page.evaluate(() => { location.hash = '/settings/language' })
    await page.locator('#language').selectOption(code)
    await expect(page.locator('html')).toHaveAttribute('lang', code)
    await page.evaluate(() => { location.hash = '/read/b' })
    await expect(settings).toBeEnabled({ timeout: 15_000 })
    await expect(page.locator('.head > *')).toHaveCount(3)
    for (const row of ['.head', '.foot']) {
      const edges = await page.locator(`${row} > :not(.unseen)`).evaluateAll(all => all.map(one => one.getBoundingClientRect()).flatMap(({ left, right }) => [left, right]))
      expect(edges, `${row} in ${code}`).toEqual(edges.toSorted((a, b) => a - b))
      expect(Math.min(...edges) >= 0 && Math.max(...edges) <= 320, `${row} in ${code}`).toBe(true)
    }
    await settings.press('Enter')
    expect(await page.locator('.tools-body').evaluate(({ scrollWidth, clientWidth }) => scrollWidth - clientWidth), code).toBe(0)
    await page.screenshot({ path: `test-results/shots/lang-${code}.png` })
    await page.keyboard.press('Escape')
  }
  await ready(page)
  await tool(page, 'Progress')
})
