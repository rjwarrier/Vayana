import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
// @ts-expect-error a plain script without types
import { engineCopy, engineSource } from '../../scripts/copy-reader.mjs'

test('the reader engine served here is exactly the one in the Android app', async () => {
  execFileSync(process.execPath, [fileURLToPath(new URL('../../scripts/copy-reader.mjs', import.meta.url))])
  const list = async (folder: string) =>
    (await readdir(folder, { recursive: true, withFileTypes: true })).filter(file => file.isFile())
      .map(file => join(file.parentPath, file.name).slice(folder.length)).sort()
  const files = await list(engineSource)
  assert.ok(files.length > 10)
  assert.deepEqual(await list(engineCopy), files)
  for (const file of files) {
    assert.ok((await readFile(engineSource + file)).equals(await readFile(engineCopy + file)), file)
  }
})
