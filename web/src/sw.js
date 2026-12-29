// The service worker: it keeps the app's own files, so that Vayana opens without a network (DESIGN.md 9).
// It never sees the library, which is in IndexedDB, and leaves every other request alone.
// vite.config.ts puts `Files`, `PdfFiles`, `Hashes`, `Policy` and `Version` in front of this. Any change to a file makes a new version.
/* global Files, PdfFiles, Hashes, Policy, Version */

const Prefix = 'vayana-'
const Name = Prefix + Version
const addressOf = path => new URL(path, registration.scope).href
const known = new Set([...Files, ...PdfFiles].map(addressOf))

const hashOf = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), byte => byte.toString(16).padStart(2, '0')).join('')

/** The caches of earlier versions, whose files are used again where they are the same. */
const olderCaches = async () => Promise.all((await caches.keys()).filter(name => name.startsWith(Prefix) && name !== Name).map(name => caches.open(name)))

/** A kept answer with exactly the content this version has, and today's policy: that is part of the answer too. */
async function keptBefore(older, path) {
  for (const cache of older) {
    const response = await cache.match(addressOf(path), { ignoreVary: true })
    if (!response || Object.entries(Policy).some(([name, value]) => response.headers.get(name) !== value)) continue
    if (await hashOf(await response.clone().arrayBuffer()) === Hashes[path]) return response
  }
  return null
}

async function fill(cache, paths, older = []) {
  // Especially for PDF's many small files: leave connections and memory for the book being read.
  const waiting = paths.values()
  await Promise.all(Array.from({ length: Math.min(6, paths.length) }, async () => {
    for (const path of waiting) {
      const address = addressOf(path)
      const same = await keptBefore(older, path)
      if (same) {
        await cache.put(address, same)
        continue
      }
      const response = await fetch(address, { cache: 'no-cache' })
      if (!response.ok) throw new Error(`${path}: ${response.status}`)
      // A page may not be answered with a response that was redirected, as some hosts do for .html addresses.
      const { status, headers } = response
      await cache.put(address, response.redirected ? new Response(response.body, { status, headers }) : response)
    }
  }))
}
/** The first file is stored last: with it, all of them are there. */
async function fillPdf(cache, older) {
  await fill(cache, PdfFiles.slice(1), older)
  await fill(cache, PdfFiles.slice(0, 1), older)
}
const hasPdf = async cache => PdfFiles.length > 0 && Boolean(await cache.match(addressOf(PdfFiles[0])))
let fillingPdf = null

addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(Name)
  const older = await olderCaches()
  let pdf = false
  for (const old of older) pdf ||= await hasPdf(old)
  await fill(cache, Files, older)
  if (pdf) await fillPdf(cache, older)
})()))

addEventListener('activate', event => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith(Prefix) && name !== Name) await caches.delete(name)
})()))

addEventListener('message', event => {
  // Otherwise a new version waits until every tab is closed, so that nobody loses the page they are reading.
  if (event.data === 'update') return void skipWaiting()
  if (event.data !== 'pdf') return
  event.waitUntil((async () => {
    const cache = await caches.open(Name)
    if (!await hasPdf(cache)) {
      fillingPdf ??= fillPdf(cache).finally(() => { fillingPdf = null })
      await fillingPdf
    }
  })().then(() => event.ports[0].postMessage(true), () => event.ports[0].postMessage(false)))
})

addEventListener('fetch', event => {
  const { request } = event
  const address = new URL(request.url)
  address.search = address.hash = ''
  if (request.method !== 'GET' || !known.has(address.href)) return
  event.respondWith((async () => {
    const cache = await caches.open(Name)
    // The kept answer has its headers too, and with them the policy that keeps books from running script.
    return await cache.match(address.href, { ignoreVary: true }) ?? fetch(request)
  })())
})
