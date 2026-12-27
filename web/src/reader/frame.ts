// Runs inside reader.html. The bridge must exist before the engine is loaded: bridge.js reports `ready` on import.
import { createInput } from './input.ts'
import { supplyPageColors } from './recolor.ts'
import { createBridge } from './shim.ts'

const emit = (type: string, payload: unknown) =>
  window.parent.postMessage({ source: 'vayana-reader', type, payload }, window.location.origin)
const input = createInput(emit)
supplyPageColors()

window.AndroidBridge = createBridge((type, payload) => {
  emit(type, payload)
  if (type === 'annotationTapped' && (payload as { annotationId?: string | null }).annotationId) input.markTapped()
  // `load` goes out before the engine lists the page among its contents.
  if (type === 'pageLoaded' || type === 'relocate') setTimeout(input.pagesChanged)
})
const engine = `${import.meta.env.BASE_URL}engine/bridge.js`
await import(/* @vite-ignore */ engine)
