// Runs inside reader.html. The bridge must exist before the engine is loaded: bridge.js reports `ready` on import.
import { createBridge } from './shim.ts'



window.AndroidBridge = createBridge((type, payload) => {
  window.parent.postMessage({ source: 'vayana-reader', type, payload }, window.location.origin)
})
const engine = `${import.meta.env.BASE_URL}engine/bridge.js`
await import(/* @vite-ignore */ engine)
