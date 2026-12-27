import { fileURLToPath } from 'node:url'
import { expect, type BrowserContext, type Page } from '@playwright/test'
import { assetPath, encryptAsset, passphraseKey, type AssetReference } from '../../src/crypto/envelope.ts'
import { zipSlice } from '../../src/sync/zip.ts'
import type { FakeGitHub } from '../fake-github.ts'

export const setupFile = fileURLToPath(new URL('../golden/library/setup.json.enc.bin', import.meta.url))
export const passphrase = 'golden-passphrase-\u263a'
export const slices = 'vayana/snapshot-slices/4000'

/** Connects the real app to the fake GitHub on [port]. */
export async function openLibrary(context: BrowserContext, port: string, keep = false, prepare = async (_: Page) => {}): Promise<Page> {
  const page = await context.newPage()
  await prepare(page)
  await page.goto(`/tests/browser/app.html?${port}`)
  await page.getByLabel('Setup file from Android').setInputFiles(setupFile)
  await page.getByLabel('Sync passphrase').fill(passphrase)
  if (keep) await page.getByLabel('Keep this browser unlocked').check()
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  // Slow in the first test of a run, which also starts the browser.
  await expect(page.getByRole('heading', { level: 1, name: 'Desk' })).toBeVisible({ timeout: 15_000 })
  return page
}

export const publish = async (fake: FakeGitHub, slice: string, records: object) =>
  void fake.files.set(`${slices}/${slice}.zip`, Buffer.from(await zipSlice(JSON.stringify(records))))

/** Encrypts [content] into the repository, as Android does. */
export async function upload(fake: FakeGitHub, content: Buffer): Promise<AssetReference> {
  const { asset, envelope } = await encryptAsset(new Uint8Array(content), await passphraseKey(passphrase))
  fake.files.set(assetPath(asset), Buffer.from(envelope))
  return asset
}

/** The file that says which slices are current, and holds the settings of Android. */
export const manifestOf = async (fake: FakeGitHub, port: string): Promise<any> => JSON.parse(await (await fetch(
  `http://127.0.0.1:${port}/repos/reader/library/contents/vayana/snapshot-latest.json?ref=${fake.commit}`,
  { headers: { authorization: `Bearer ${fake.token}` } })).text())
