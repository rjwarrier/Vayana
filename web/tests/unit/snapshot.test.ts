import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import test from 'node:test'
import { overlayProgress } from '../../src/sync/overlay.ts'
import { assembleSnapshot, parseManifest, type JsonRecord } from '../../src/sync/snapshot.ts'
import { unzipSlice } from '../../src/sync/zip.ts'

const library = new URL('../golden/library/', import.meta.url)
const protocol = await readFile(new URL('../../../kindle/vayana.koplugin/protocol.lua', import.meta.url), 'utf8')
const text = (path: string) => readFile(new URL(path, library), 'utf8')
const manifestText = await text('vayana/snapshot-latest.json')
const slices = new Map<string, string>()
for (const [key, path] of parseManifest(manifestText).paths) {
  slices.set(key, await unzipSlice(new Uint8Array(await readFile(new URL(path, library)))))
}
const booksOf = (key: string): JsonRecord[] => JSON.parse(slices.get(key)!).books

/** Android writes a cleared field as null, Lua drops it. Both mean "none". */
const withoutNulls = (records: JsonRecord[]) =>
  records.map(record => Object.fromEntries(Object.entries(record).filter(([, value]) => value !== null)))

test('the library reads the same as in the Android app', async () => {
  const snapshot = assembleSnapshot(parseManifest(manifestText), slices)
  const expected = JSON.parse(await text('expected.json'))
  for (const [array, records] of Object.entries(snapshot)) {
    assert.deepEqual(withoutNulls(records), withoutNulls(expected[array]), array)
  }
  const book = (id: string) => snapshot.books.find(({ syncId }) => syncId === id)!
  assert.equal(book('reading').readingPercent, 0.5)
  assert.equal(book('stale-progress').readingPercent, 0.75)
  assert.equal(book('rated').rating, 4.5)
  assert.equal(book('queued').readNextAddedAt, undefined)
  assert.equal(book('finished').finishedReadingAt, undefined)
  assert.equal(book('paused').readingDisposition, 'PAUSED')
  assert.deepEqual(book('reading').futureField, { kept: true })
  assert.equal(snapshot.annotations.length, 3)
})

test('positions laid over the books match the Kindle', () => {
  const cases: [string, JsonRecord[], JsonRecord[]][] = [['golden', booksOf('books'), booksOf('readingProgress')]]
  const book = { syncId: 'a', fileHash: 'h', updatedAt: 100, totalReadingSeconds: 5 }
  const stamps = [undefined, 50, 150]
  for (const lastReadAt of stamps) for (const readingDisposition of [undefined, 'READING', 'PAUSED', 'ODD'])
    for (const dispositionUpdatedAt of stamps) for (const finishedReadingAt of [undefined, 120])
      for (const readingPercent of [undefined, 0.5, 1.5]) for (const ratingUpdatedAt of stamps) {
        const entry = JSON.parse(JSON.stringify({
          syncId: 'a', fileHash: 'h', lastLocator: 'epubcfi(/6/8)', lastReadAt, readingDisposition, dispositionUpdatedAt,
          finishedReadingAt, readingPercent, ratingUpdatedAt, rating: 4, readNextUpdatedAt: lastReadAt, updatedAt: 90,
        }))
        for (const base of [book, { ...book, lastReadAt: 100, readingDisposition: 'READING', dispositionUpdatedAt: 100,
          ratingUpdatedAt: 100, rating: 1, readNextAddedAt: 100, finishedReadingAt: 90, lastLocator: 'epubcfi(/6/2)' }]) {
          cases.push([JSON.stringify([base, entry]), [base], [entry]])
        }
      }
  const kindle = kindleOverlay(cases.map(([, books, entries]) => ({ books, entries })))
  cases.forEach(([name, books, entries], index) => {
    const ours = structuredClone(books)
    overlayProgress(ours, entries)
    assert.deepEqual(withoutNulls(ours), kindle[index], name)
  })
  assert.ok(cases.length > 800)
})

test('laying the same positions over the books twice changes nothing', () => {
  const books = booksOf('books')
  overlayProgress(books, booksOf('readingProgress'))
  const once = structuredClone(books)
  overlayProgress(books, booksOf('readingProgress'))
  assert.deepEqual(books, once)
})

test('a missing or unreadable part stops the sync instead of looking empty', () => {
  const manifest = parseManifest(manifestText)
  for (const key of ['books', 'annotations', 'communityQuotes.3', 'readingProgress']) {
    const partial = new Map(slices)
    partial.delete(key)
    assert.throws(() => assembleSnapshot(manifest, partial), /missing/, key)
  }
  assert.throws(() => assembleSnapshot(manifest, new Map(slices).set('shelves', '{"shel')), /could not be read/)
  assert.throws(() => assembleSnapshot(manifest, new Map(slices).set('shelves', '{}')), /no list of shelves/)
})

test('newer formats and bad paths are refused', () => {
  const manifest = JSON.parse(manifestText)
  const parse = (changes: object) => () => parseManifest(JSON.stringify({ ...manifest, ...changes }))
  assert.throws(parse({ sliceVersion: 3 }), { reason: 'newer' })
  assert.throws(parse({ formatVersion: 2 }), { reason: 'newer' })
  for (const books of [
    'vayana/snapshot-slices/../secret.json', 'https://evil.invalid/books.zip', 'vayana/snapshot-slices/4000/shelves.zip',
    'vayana/snapshot-slices/4000/books.zip?x', 7,
  ]) assert.throws(parse({ slices: { ...manifest.slices, books } }), { reason: 'damaged' })
  assert.throws(parse({ slices: {} }), { reason: 'damaged' })
  assert.throws(() => parseManifest('[]'), { reason: 'damaged' })
})

test('a snapshot from before slices is read from the index itself', () => {
  const manifest = parseManifest(JSON.stringify({ formatVersion: 1, books: [{ syncId: 'a' }], shelves: [{ syncId: 's' }] }))
  const snapshot = assembleSnapshot(manifest, new Map())
  assert.deepEqual([snapshot.books.length, snapshot.shelves.length, snapshot.tombstones.length], [1, 1, 0])
})

/** Runs the Kindle's own P.overlay (protocol.lua) in a Lua interpreter. */
function kindleOverlay(cases: { books: JsonRecord[]; entries: JsonRecord[] }[]): JsonRecord[][] {
  const { lua, lauxlib, lualib, to_luastring, to_jsstring } = createRequire(import.meta.url)('fengari')
  const L = lauxlib.luaL_newstate()
  lualib.luaL_openlibs(L)
  const quote = (value: string) => `"${[...new TextEncoder().encode(value)].map(byte => `\\${String(byte).padStart(3, '0')}`).join('')}"`
  const literal = (value: unknown): string => {
    if (value === null || value === undefined) return 'nil'
    if (typeof value === 'string') return quote(value)
    if (typeof value === 'number') return Number.isInteger(value) ? `${value}.0` : String(value)
    if (Array.isArray(value)) return `{${value.map(literal).join(',')}}`
    if (typeof value === 'object') return `{${Object.entries(value).map(([key, item]) => `[${quote(key)}]=${literal(item)}`).join(',')}}`
    return String(value)
  }
  const run = (source: string): string => {
    const status = lauxlib.luaL_loadstring(L, to_luastring(source)) || lua.lua_pcall(L, 0, 1, 0)
    if (status !== lua.LUA_OK) throw new Error(to_jsstring(lua.lua_tostring(L, -1)))
    const result = lua.lua_isstring(L, -1) ? to_jsstring(lua.lua_tostring(L, -1)) : ''
    lua.lua_settop(L, 0)
    return result
  }
  run(`P=(function() ${protocol}\nend)()
    function encode(value)
      if type(value)=="string" then return '"'..value:gsub('[%c"\\\\\\128-\\255]',function(c)return string.format("\\\\u%04x",c:byte())end)..'"' end
      if type(value)~="table" then return type(value)=="number" and string.format("%.17g",value) or tostring(value) end
      local parts={}
      if value[1]~=nil then for _,item in ipairs(value)do parts[#parts+1]=encode(item)end return "["..table.concat(parts,",").."]" end
      for key,item in pairs(value)do parts[#parts+1]=encode(key)..":"..encode(item)end
      return "{"..table.concat(parts,",").."}"
    end`)
  return cases.map(({ books, entries }) => {
    const result = run(`return encode(P.overlay({books=${literal(books)}},{books=${literal(entries)}}).books)`)
    // Lua strings are bytes: each was escaped on its own, so put the UTF-8 back together.
    return JSON.parse(result, (_, value) => typeof value === 'string'
      ? new TextDecoder().decode(Uint8Array.from(value, character => character.charCodeAt(0))) : value)
  })
}
