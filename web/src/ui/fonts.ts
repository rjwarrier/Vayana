/** The user's own fonts for books. They are kept in this browser only, and read once for the whole app. */
import { useEffect, useState } from 'preact/hooks'
import { faceOf, FontError, type FontFile, type OwnFamily } from '../fonts.ts'
import type { Store } from '../store/db.ts'
import { text } from '../text.ts'

/** Large enough for Chinese and Japanese fonts. */
const MostBytes = 40e6
let families: readonly OwnFamily[] = []
let loading: Promise<void> | null = null
let shown: FontFace[] = []
const listeners = new Set<() => void>()

async function read(store: Store): Promise<void> {
  const files = await store.fonts().catch(() => [])
  const old = families
  const byFamily = Map.groupBy(files, ({ family }) => family)
  families = [...byFamily].sort(([a], [b]) => a.localeCompare(b)).map(([family, faces], index) => ({
    family, css: `own-${index}`,
    faces: faces.map(({ weight, italic, bytes }) => ({ weight, italic, url: URL.createObjectURL(new Blob([bytes])) })),
  }))
  // For the app itself: the buttons that choose a font are written in it.
  for (const face of shown) document.fonts.delete(face)
  shown = families.flatMap(({ css, faces }) => faces.map(({ weight, italic, url }) => new FontFace(css, `url(${url})`, { weight, style: italic ? 'italic' : 'normal' })))
  for (const face of shown) document.fonts.add(face)
  for (const listener of listeners) listener()
  for (const { url } of old.flatMap(({ faces }) => faces)) URL.revokeObjectURL(url)
}
/** Also for a book that is about to open, so that it is not drawn twice. */
export async function ownFonts(store: Store): Promise<readonly OwnFamily[]> {
  await (loading ??= read(store))
  return families
}
export const readFontsAgain = (store: Store) => loading = read(store)

export function useOwnFonts(store: Store): readonly OwnFamily[] {
  const [, redraw] = useState(0)
  useEffect(() => {
    const changed = () => redraw(count => count + 1)
    listeners.add(changed)
    void ownFonts(store).then(changed)
    return () => { listeners.delete(changed) }
  }, [store])
  return families
}

/** Keeps those that the browser can use, and names the font. Throws with the first file that is none. */
export async function addFonts(store: Store, files: readonly File[]): Promise<string> {
  const fonts: FontFile[] = []
  for (const file of files) {
    const refused = () => new FontError(`${file.name}: ${text.appearance.importFailed}.`)
    if (file.size > MostBytes) throw refused()
    const bytes = new Uint8Array(await file.arrayBuffer())
    await new FontFace('check', bytes).load().catch(() => { throw refused() })
    const face = faceOf(file.name)
    fonts.push({ ...face, family: face.family || text.appearance.unnamedFont, bytes })
  }
  await store.putFonts(fonts)
  await readFontsAgain(store)
  return fonts[0]!.family
}
export async function removeFont(store: Store, family: string): Promise<void> {
  await store.removeFont(family)
  await readFontsAgain(store)
}
