import { defineConfig, devices } from '@playwright/test'

// Another port lets a second run go on at the same time. Vite would refuse a second server without --bypass-lock.
const port = process.env.PORT ?? '4173'

export default defineConfig({
  testDir: 'tests/browser',
  fullyParallel: true,
  workers: 3,
  reporter: 'list',
  // The service worker has tests of its own. Elsewhere it would answer requests that a test wants to change.
  use: { serviceWorkers: 'block', baseURL: `http://127.0.0.1:${port}`, viewport: { width: 1000, height: 700 } },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1000, height: 700 } } },
    {
      name: 'firefox',
      use: {
        ...devices['Desktop Firefox'], viewport: { width: 1000, height: 700 },
        // For a PC where Playwright's own copy does not start: see README.md.
        launchOptions: { executablePath: process.env.FIREFOX_EXE },
      },
    },
    { name: 'webkit', use: { ...devices['Desktop Safari'], viewport: { width: 1000, height: 700 } } },
  ],
  webServer: { command: `npx vite preview --mode test --outDir dist-test --bypass-lock --port ${port}`, url: `http://127.0.0.1:${port}/reader.html` },
})
