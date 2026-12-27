import type { AndroidBridge } from './engine.ts'
import { isolateSection } from './isolate.ts'

const isText = (type: string) => /xml|html|script|css/.test(type)

/**
 * Stands in for the object Android injects into the reader (JsBridge in FoliateBookEngine.kt). `entryUrl` and
 * `savePageImage` are left out on purpose: the engine checks for them and takes its ordinary path. [css] goes into every
 * section.
 */
export function createBridge(emit: (type: string, payload: unknown) => void, css: string): AndroidBridge {
  const urls = new Map<string, string>()
  return {
    onEvent: (type, json) => emit(type, JSON.parse(json)),
    // No type means the engine reads the whole file as a Blob, which stays on disk and is sliced for pdf.js.
    bookInfo: () => '{}',
    registerResource(declaredType, base64) {
      const bytes = Uint8Array.from(atob(base64), character => character.charCodeAt(0))
      // The type comes from the book. Without one, the browser would guess, and could guess HTML.
      const type = String(declaredType ?? '').split(';')[0]!.trim().toLowerCase() || 'application/octet-stream'
      // The engine hands text over as UTF-8, whatever encoding the file still claims to have.
      const blob = isText(type)
        ? new Blob([isolateSection(type, new TextDecoder().decode(bytes), css)], { type: `${type};charset=utf-8` })
        : new Blob([bytes], { type })
      const url = URL.createObjectURL(blob)
      urls.set(url.slice(url.lastIndexOf('/') + 1), url)
      return url
    },
    unregisterResource(id) {
      const url = urls.get(id)
      if (!url) return
      URL.revokeObjectURL(url)
      urls.delete(id)
    },
  }
}
