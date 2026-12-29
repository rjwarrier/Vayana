// Runs inside reader.html. The bridge must exist before the engine is loaded: bridge.js reports `ready` on import.
import { isAppleTouch } from '../device.ts'
import { builtInFaces } from './faces.ts'
import { createInput } from './input.ts'
import { supplyPageColors } from './recolor.ts'
import { createBridge } from './shim.ts'

const emit = (type: string, payload: unknown) =>
  window.parent.postMessage({ source: 'vayana-reader', type, payload }, window.location.origin)
const input = createInput(emit)
supplyPageColors()
const faces = await builtInFaces(new URL(import.meta.env.BASE_URL, location.href).href)

window.AndroidBridge = createBridge((type, payload) => {
  emit(type, payload)
  if (type === 'annotationTapped' && (payload as { annotationId?: string | null }).annotationId) input.markTapped()
  // `load` goes out before the engine lists the page among its contents.
  if (type === 'pageLoaded' || type === 'relocate') setTimeout(input.pagesChanged)
}, faces)
/**
 * A PDF file that has an `ocrKey` makes the engine ask for `/ocr/<key>/<page>.json` where a page has no text of its own.
 * Both are answered here, so that the decrypted text is only ever in memory.
 */
Object.defineProperty(File.prototype, 'ocrKey', { get: () => window.recognized?.key ?? null })
const network = window.fetch.bind(window)
window.fetch = async (input, init) => {
  const page = typeof input === 'string' ? /^\/ocr\/[\da-f]{64}\/(\d+)\.json$/.exec(input)?.[1] : undefined
  if (page === undefined) return network(input, init)
  const json = await window.recognized?.page(Number(page)) ?? null
  return new Response(json, { status: json === null ? 404 : 200 })
}
// An iPad or iPhone closes a page that takes too much memory, without a word. There one page is drawn ahead instead of
// three, also on the screen of an iPad Pro, and a page zoomed far in is a little less sharp.
if (isAppleTouch) window.VayanaPdfLimits = { canvasPixels: 8_000_000, aheadPixels: 6_000_000, pagesAhead: 1 }
const engine = `${import.meta.env.BASE_URL}engine/bridge.js`
await import(/* @vite-ignore */ engine)
