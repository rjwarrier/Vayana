import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { runInNewContext } from 'node:vm'

test('offline installs bound network concurrency and concurrent PDF requests share one download', async () => {
  const script = await readFile(new URL('../../src/sw.js', import.meta.url), 'utf8')
  const listeners = new Map<string, (event: any) => void>()
  const saved = new Map<string, Response>()
  const requests: string[] = []
  let running = 0
  let peak = 0
  const cache = { match: async (path: string) => saved.get(path), put: async (path: string, value: Response) => { saved.set(path, value) } }
  const files = Array.from({ length: 25 }, (_, index) => `file-${index}`)
  const pdf = Array.from({ length: 20 }, (_, index) => `pdf-${index}`)
  runInNewContext(script, {
    Files: files, PdfFiles: pdf, Hashes: {}, Policy: {}, Version: 'test', URL, Response, crypto,
    registration: { scope: 'https://vayana.test/' },
    caches: { open: async () => cache, keys: async () => [] },
    addEventListener: (name: string, listener: (event: any) => void) => listeners.set(name, listener),
    fetch: async (address: string) => {
      requests.push(address)
      peak = Math.max(peak, ++running)
      await new Promise(resolve => setTimeout(resolve, 2))
      running--
      return new Response('kept')
    },
  })
  const install = new Promise<void>((resolve, reject) => listeners.get('install')!({ waitUntil: (task: Promise<void>) => task.then(resolve, reject) }))
  await install
  assert.equal(requests.length, files.length)
  assert.ok(peak <= 6, `peak requests: ${peak}`)
  const keepPdf = () => new Promise<boolean>((resolve, reject) => listeners.get('message')!({
    data: 'pdf', ports: [{ postMessage: resolve }], waitUntil: (task: Promise<void>) => task.catch(reject),
  }))
  assert.deepEqual(await Promise.all([keepPdf(), keepPdf()]), [true, true])
  assert.equal(requests.length, files.length + pdf.length, 'PDF files should be fetched once')
  assert.equal(await keepPdf(), true)
  assert.equal(requests.length, files.length + pdf.length)
  assert.ok(peak <= 6)
  assert.equal([...saved.keys()].at(-1), 'https://vayana.test/pdf-0', 'PDF completion marker is kept last')
})

test('an update only fetches files that changed, were damaged, or came with another policy', async () => {
  const script = await readFile(new URL('../../src/sw.js', import.meta.url), 'utf8')
  const at = (path: string) => `https://vayana.test/${path}`
  const sha = (content: string) => createHash('sha256').update(content).digest('hex')
  const policy = { 'content-security-policy': 'new' }
  const answer = (content: string, value = 'new') => new Response(content, { headers: { 'content-security-policy': value } })
  const stores = new Map([['vayana-old', new Map([
    [at('same'), answer('same')], [at('changed'), answer('before')], [at('damaged'), answer('half')], [at('policy'), answer('policy', 'old')],
    [at('pdf'), answer('pdf')],
  ])], ['other', new Map([[at('new'), answer('new')]])]])
  const requests: string[] = []
  const listeners = new Map<string, (event: any) => void>()
  runInNewContext(script, {
    Files: ['same', 'changed', 'damaged', 'policy', 'new'], PdfFiles: ['pdf'], Version: 'next', URL, Response, crypto, Policy: policy,
    Hashes: Object.fromEntries(['same', 'changed', 'damaged', 'policy', 'new', 'pdf'].map(path => [path, sha(path)])),
    registration: { scope: at('') },
    caches: {
      keys: async () => [...stores.keys()],
      open: async (name: string) => {
        if (!stores.has(name)) stores.set(name, new Map())
        const store = stores.get(name)!
        return { match: async (path: string) => store.get(path), put: async (path: string, value: Response) => { store.set(path, value) } }
      },
    },
    addEventListener: (name: string, listener: (event: any) => void) => listeners.set(name, listener),
    fetch: async (address: string) => {
      requests.push(address)
      return answer(address.slice(at('').length))
    },
  })
  await new Promise<void>((resolve, reject) => listeners.get('install')!({ waitUntil: (task: Promise<void>) => task.then(resolve, reject) }))
  assert.deepEqual(requests.sort(), ['changed', 'damaged', 'new', 'policy'].map(at))
  const kept = stores.get('vayana-next')!
  for (const path of ['same', 'changed', 'damaged', 'policy', 'new', 'pdf']) assert.equal(await kept.get(at(path))!.text(), path)
})
