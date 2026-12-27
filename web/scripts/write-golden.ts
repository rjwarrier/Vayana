// Writes tests/golden/from-web: files made by the web app that WebGoldenLibraryTest.kt opens with Android's own code.
// Run with `node scripts/write-golden.ts` after changing the envelope or the zip writer.
import { mkdir, writeFile } from 'node:fs/promises'
import { encryptAsset, passphraseKey } from '../src/crypto/envelope.ts'
import { zipSlice } from '../src/sync/zip.ts'

const folder = new URL('../tests/golden/from-web/', import.meta.url)
const passphrase = 'golden-passphrase-\u263a'
const text = 'Written by the web app. \u0d35\u0d3e\u0d2f\u0d28. '.repeat(200)
const { asset, envelope } = await encryptAsset(new TextEncoder().encode(text), await passphraseKey(passphrase))

await mkdir(folder, { recursive: true })
await writeFile(new URL('asset.bin', folder), envelope)
await writeFile(new URL('slice.zip', folder), await zipSlice(JSON.stringify({ books: [{ syncId: 'book-web', title: text }] })))
await writeFile(new URL('about.json', folder), JSON.stringify({ passphrase, text, asset }, null, 2) + '\n')
