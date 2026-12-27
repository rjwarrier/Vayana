/**
 * Draws the icon of the installed app in the other colours of style.css, and writes the file each is installed with.
 * Every colour has its own addresses: browsers take a new icon only from a new address. Teal is the one Android has.
 * After a change of the colours: node scripts/icons.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { chromium } from '@playwright/test'

const folder = new URL('../public/', import.meta.url)
const read = path => readFileSync(new URL(path, folder), 'utf8')
const icon = read('app-icons/icon.svg')
const manifest = read('manifests/manifest.webmanifest')
const browser = await chromium.launch()
const page = await browser.newPage()
for (const [, color, rules] of read('../src/ui/style.css').matchAll(/^\[data-color=(\w+)\] \{([^}]*)\}/gm)) {
  const light = name => new RegExp(`--${name}: light-dark\\((#\\w+)`).exec(rules)[1]
  const drawn = icon.replaceAll('#006a60', light('accent'))
  writeFileSync(new URL(`app-icons/icon-${color}.svg`, folder), drawn)
  writeFileSync(new URL(`manifests/manifest-${color}.webmanifest`, folder), manifest.replaceAll('/icon-', `/icon-${color}-`)
    .replace('#006a60', light('accent')).replace('#f4fbf8', light('page')))
  await page.setContent(`<style>body { margin: 0 } svg { display: block; width: 100vw }</style>${drawn}`)
  for (const size of [180, 192, 512]) {
    await page.setViewportSize({ width: size, height: size })
    await page.screenshot({ path: new URL(`app-icons/icon-${color}-${size}.png`, folder).pathname.replace(/^\/(?=\w:)/, '') })
  }
}
await browser.close()
