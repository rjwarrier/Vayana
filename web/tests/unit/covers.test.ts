import assert from 'node:assert/strict'
import test from 'node:test'
import type { Bytes } from '../../src/bytes.ts'
import { Covers } from '../../src/library/covers.ts'
import type { Store } from '../../src/store/db.ts'
import type { Session } from '../../src/sync/connection.ts'

test('closing the library settles queued covers and discards loads still in flight', async () => {
  const finish: ((bytes: Bytes) => void)[] = []
  const store = { cover: () => new Promise<Bytes>(resolve => finish.push(resolve)) } as unknown as Store
  const covers = new Covers(store, {} as Session)
  const assets = Array.from({ length: 8 }, (_, id) => ({ id: `cover-${id}`.padEnd(32, '0'), sha256: 'a'.repeat(64), sizeBytes: 1 }))
  const pending = assets.map(asset => covers.load(asset, new AbortController().signal))
  assert.equal(finish.length, 4)
  covers.close()
  for (const resolve of finish) resolve(new Uint8Array([1]))
  assert.deepEqual(await Promise.all(pending), assets.map(() => null))
  for (const asset of assets) assert.equal(covers.address(asset), undefined)
  assert.equal(await covers.load(assets[0]!, new AbortController().signal), null)
  assert.equal(finish.length, 4, 'closing must not start queued requests')
})

test('a cover cancelled before it is queued never reads storage', async () => {
  const covers = new Covers({ cover: () => { throw new Error('unexpected read') } } as unknown as Store, {} as Session)
  assert.equal(await covers.load({ id: 'cover', sha256: '', sizeBytes: 1 }, AbortSignal.abort()), null)
})
