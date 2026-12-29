import assert from 'node:assert/strict'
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
    Files: files, PdfFiles: pdf, Version: 'test', URL, Response,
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
