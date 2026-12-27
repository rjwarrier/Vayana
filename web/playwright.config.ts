import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/browser',
  fullyParallel: true,
  workers: 3,
  reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:4173', viewport: { width: 1000, height: 700 } },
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
  webServer: { command: 'npx vite preview --mode test --outDir dist-test', url: 'http://127.0.0.1:4173/reader.html' },
})
