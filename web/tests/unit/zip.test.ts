import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { MaxSliceBytes, unzipSlice, zipSlice } from '../../src/sync/zip.ts'

test('a slice zipped by Android opens, and one zipped here opens again', async () => {
  const android = await readFile(new URL('../golden/library/vayana/snapshot-slices/4000/books.zip', import.meta.url))
  assert.equal(JSON.parse(await unzipSlice(new Uint8Array(android))).deviceLabel, 'Golden phone')
  const json = JSON.stringify({ books: [{ title: '\u0d35\u0d3e\u0d2f\u0d28 \u{1f4d6}' }] })
  assert.equal(await unzipSlice(await zipSlice(json)), json)
  assert.equal(await unzipSlice(await zipSlice('')), '')
})

test('the same records always give the same file', async () => {
  assert.deepEqual(await zipSlice('{"books":[]}'), await zipSlice('{"books":[]}'))
})

test('damaged zips are refused', async () => {
  const zip = await zipSlice(JSON.stringify({ books: Array.from({ length: 50 }, (_, n) => ({ syncId: `book-${n}` })) }))
  await assert.rejects(unzipSlice(zip.slice(0, -1)))
  await assert.rejects(unzipSlice(new Uint8Array(0)))
  for (const at of [0, 48, 60, zip.length - 60, zip.length - 22]) {
    const changed = zip.slice()
    changed[at]! ^= 0x55
    await assert.rejects(unzipSlice(changed), `byte ${at} was changed`)
  }
})

test('the 16 MiB limit counts unpacked bytes, whatever the zip claims', async () => {
  assert.equal((await unzipSlice(await zipSlice('x'.repeat(MaxSliceBytes)))).length, MaxSliceBytes)
  await assert.rejects(zipSlice('x'.repeat(MaxSliceBytes + 1)))
  await assert.rejects(zipSlice('\u96ea'.repeat(6 * 1024 * 1024)))

  // A small file that unpacks to far more than it says.
  const { deflateRawSync } = await import('node:zlib')
  const honest = await zipSlice('x')
  const packed = deflateRawSync(Buffer.alloc(MaxSliceBytes * 2))
  const start = 30 + 'annotations.json'.length
  const centralStart = new DataView(honest.buffer).getUint32(honest.length - 22 + 16, true)
  const bomb = new Uint8Array([...honest.slice(0, start), ...packed, ...honest.slice(centralStart)])
  const view = new DataView(bomb.buffer)
  view.setUint32(start + packed.length + 20, packed.length, true)
  view.setUint32(bomb.length - 22 + 16, start + packed.length, true)
  await assert.rejects(unzipSlice(bomb), /larger than 16 MiB/)
})
