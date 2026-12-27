import { expect, test } from '@playwright/test'
import { FakeGitHub } from '../fake-github.ts'
import { openLibrary } from './connected.ts'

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
    for (const path of ['/', '/books', '/book/reading', '/shelves', '/notebook', '/statistics', '/year', '/highlights', '/lookups', '/words', '/settings', '/settings/connection', '/settings/about', '/notebook/reading', '/deleted', '/add']) {
      await page.evaluate(path => { location.hash = path }, path)
      await expect(page.locator('h1')).toBeFocused()
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${path} in ${code}`).toBeLessThanOrEqual(320)
    }
  }
  await expect(page.getByRole('link', { name: 'Settings', exact: true })).toBeVisible()
})
