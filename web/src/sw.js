// The service worker: it keeps the app's own files, so that Vayana opens without a network (DESIGN.md 9).
// It never sees the library, which is in IndexedDB, and leaves every other request alone.
// vite.config.ts puts `Files`, `PdfFiles` and `Version` in front of this. Any change to a file makes a new version.
/* global Files, PdfFiles, Version */

const Prefix = 'vayana-'
const Name = Prefix + Version
const addressOf = path => new URL(path, registration.scope).href
const known = new Set([...Files, ...PdfFiles].map(addressOf))

async function fill(cache, paths) {
  // Especially for PDF's many small files: leave connections and memory for the book being read.
  const waiting = paths.values()
  await Promise.all(Array.from({ length: Math.min(6, paths.length) }, async () => {
    for (const path of waiting) {
      const address = addressOf(path)
      const response = await fetch(address, { cache: 'no-cache' })
      if (!response.ok) throw new Error(`${path}: ${response.status}`)
      // A page may not be answered with a response that was redirected, as some hosts do for .html addresses.
      const { status, headers } = response
      await cache.put(address, response.redirected ? new Response(response.body, { status, headers }) : response)
    }
  }))
}
/** The first file is stored last: with it, all of them are there. */
async function fillPdf(cache) {
  await fill(cache, PdfFiles.slice(1))
  await fill(cache, PdfFiles.slice(0, 1))
}
const hasPdf = async cache => PdfFiles.length > 0 && Boolean(await cache.match(addressOf(PdfFiles[0])))
let fillingPdf = null

addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(Name)
  let pdf = false
  for (const name of await caches.keys()) {
    if (name.startsWith(Prefix) && name !== Name) pdf ||= await hasPdf(await caches.open(name))
  }
  await fill(cache, Files)
  if (pdf) await fillPdf(cache)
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
