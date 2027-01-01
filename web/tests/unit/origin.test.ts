import assert from 'node:assert/strict'
import test from 'node:test'
import { originOf } from '../../src/sync/library.ts'

const from = (deviceLabel: unknown, exportedAt: unknown, reader = '') =>
  originOf({ parts: new Map([['readingProgress', { deviceLabel, exportedAt }]]) }, 100, reader, 'Web')

test('a newer place names the device that synced it, and when', () => {
  assert.deepEqual(from('Kindle', 150, 'Kindle'), { device: 'Kindle', syncedAt: 150 })
  assert.deepEqual(from(' Phone ', 150), { device: 'Phone', syncedAt: 150 })
})

test('another device that wrote the positions later is not taken for the one that read', () => {
  assert.deepEqual(from('Web', 150, 'Kindle'), { device: 'Kindle', syncedAt: null })
  assert.deepEqual(from('Phone', 150, 'Kindle'), { device: 'Kindle', syncedAt: null })
  assert.deepEqual(from('Web', 150), { device: '', syncedAt: null })
  assert.deepEqual(from('Kindle', 50, 'Kindle'), { device: 'Kindle', syncedAt: null })
  assert.deepEqual(from(undefined, undefined), { device: '', syncedAt: null })
  assert.deepEqual(originOf({ parts: new Map() }, 100, 'Kindle', 'Web'), { device: 'Kindle', syncedAt: null })
})
