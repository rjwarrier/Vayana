/**
 * The built-in fonts, for every section of a book. In Chromium no service worker answers a blob: document, so without a
 * network a section cannot get their files. The reader's own page can, and hands on addresses in memory.
 *
 * They are not in bookCss: the engine keys the page counts on that, and these addresses are new each time.
 */
const Faces = [
  ['Libron', 'engine/fonts/Libron-Regular.ttf', '400', 'normal'], ['Libron', 'engine/fonts/Libron-Bold.ttf', '700', 'normal'],
  ['Libron', 'engine/fonts/Libron-Italic.ttf', '400', 'italic'], ['Libron', 'engine/fonts/Libron-BoldItalic.ttf', '700', 'italic'],
  ['Vayana Literata', 'fonts/Literata.woff2', '400 700', 'normal'], ['Vayana Inter', 'fonts/Inter.woff2', '400 700', 'normal'],
  ['Vayana Manrope', 'fonts/Manrope.woff2', '400 700', 'normal'], ['Vayana JetBrains Mono', 'fonts/JetBrainsMono.woff2', '400 700', 'normal'],
] as const

/** [base] is the address of the app. All faces are named, as the browser only loads those that a page uses. */
export async function builtInFaces(base: string): Promise<string> {
  // Without a service worker the app itself came from the network, so the sections can ask there too.
  const kept = Boolean(navigator.serviceWorker?.controller)
  const rules = await Promise.all(Faces.map(async ([name, path, weight, style]) => {
    const url = kept ? await inMemory(base + path) : base + path
    return `@font-face{font-family:'${name}';src:url('${url}');font-weight:${weight};font-style:${style};font-display:swap;}`
  }))
  return rules.join('')
}

/** A file that cannot be had keeps its own address: a book opens without its font too. */
async function inMemory(address: string): Promise<string> {
  try {
    const response = await fetch(address)
    return response.ok ? URL.createObjectURL(await response.blob()) : address
  } catch {
    return address
  }
}
