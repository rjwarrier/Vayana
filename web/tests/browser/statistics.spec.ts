import { expect, test } from '@playwright/test'
import { FakeGitHub } from '../fake-github.ts'
import { openLibrary, publish } from './connected.ts'

let fake: FakeGitHub
let port: string

test.beforeEach(async () => {
  fake = new FakeGitHub()
  port = new URL(await fake.start()).port
})
test.afterEach(() => fake.stop())

/** Noon, so that no session of a test runs into the next day. */
const now = new Date(2026, 9, 21, 12).getTime()
const Day = 24 * 60 * 60_000

test('reading time, streak and the books of the year', async ({ context }, info) => {
  const finished = Array.from({ length: 14 }, (_, index) => ({
    syncId: `done${index}`, title: `Finished ${index}`, format: 'EPUB', createdAt: 1, readingPercent: 1, totalReadingSeconds: 6000,
    startedReadingAt: now - (index * 20 + 12) * Day, finishedReadingAt: now - (index * 20 + 2) * Day,
  }))
  await publish(fake, 'books', { books: [
    { syncId: 'a', title: 'The long one', format: 'EPUB', createdAt: 1, readingPercent: 0.4, totalReadingSeconds: 9000, lastReadAt: now }, ...finished,
  ] })
  await publish(fake, 'reading-sessions', { readingSessions: Array.from({ length: 200 }, (_, index) => index).filter(ago => ago < 3 || ago % 4).map(ago => {
    const startedAt = now - ago * Day - 3 * 60 * 60_000
    const durationSeconds = (10 + ago * 7 % 50) * 60
    return { syncId: `s${ago}`, bookSyncId: ago % 3 ? 'a' : 'done0', startedAt, endedAt: startedAt + durationSeconds * 1000, durationSeconds, deviceName: ago % 2 ? 'Phone' : 'Kindle' }
  }) })
  const page = await openLibrary(context, port, false, page => page.clock.setFixedTime(now))
  await page.getByRole('link', { name: 'Statistics' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Statistics' })).toBeFocused()
  await expect(page.getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByText('4 days in a row')).toBeVisible()
  await expect(page.getByText(/^14 of \d+ books finished$/)).toBeVisible()

  // The week starts on Sunday: today 10, yesterday 17, 24 and 31 minutes.
  await expect(page.locator('.total')).toHaveText('1 h 22 min')
  await page.getByText('Show the numbers').first().click()
  await expect(page.getByRole('table', { name: 'By day', exact: true }).getByRole('row')).toHaveCount(5)
  await page.getByLabel('Period').selectOption('This year')
  await expect(page.getByRole('table', { name: 'By month', exact: true }).getByRole('row')).toHaveCount(11)

  await page.getByRole('button', { name: 'Show all 14' }).click()
  await page.getByRole('link', { name: 'Finished 13' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Finished 13' })).toBeFocused()
  await page.goBack()
  await expect(page.getByLabel('Period')).toHaveValue('year')
  for (const [width, scheme] of [[1000, 'light'], [320, 'dark']] as const) {
    await page.setViewportSize({ width, height: 800 })
    await page.emulateMedia({ colorScheme: scheme })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.screenshot({ path: info.outputPath(`${width}.png`), fullPage: true })
  }
})

test('a library without any reading', async ({ context }) => {
  await publish(fake, 'books', { books: [] })
  await publish(fake, 'reading-sessions', { readingSessions: [] })
  const page = await openLibrary(context, port)
  await page.getByRole('link', { name: 'Statistics' }).click()
  await expect(page.getByText('Nothing read this week yet.')).toBeVisible()
  await expect(page.getByText('No streak at the moment')).toBeVisible()
})
