/**
 * The language of the app's own screens. English is in text.ts. The others only have what the Android app has translated
 * in the same words (scripts/import-translations.ts), and leave the rest in English, so they have to be chosen.
 */
import { text } from './text.ts'

export const Languages: Record<string, string> = {
  en: 'English', de: 'Deutsch', es: 'Español', fr: 'Français', it: 'Italiano', ml: 'മലയാളം', pt: 'Português', ru: 'Русский', ta: 'தமிழ்',
}
const Key = 'vayana.language'
const files = import.meta.glob<Record<string, string>>('./translations/*.json', { import: 'default' })

let shown = 'en'
const english = new Map<string, string>()
const listeners = new Set<() => void>()
export const language = () => shown

function put(path: string, value: string): void {
  const names = path.split('.')
  const last = names.pop()!
  const place = names.reduce<any>((part, name) => part?.[name], text)
  if (typeof place?.[last] !== 'string') return
  if (!english.has(path)) english.set(path, place[last])
  place[last] = value
}

/** Changes the words in place: every screen looks them up when it is drawn. */
export async function setLanguage(code: string): Promise<void> {
  const words = code === 'en' ? {} : await files[`./translations/${code}.json`]!()
  for (const [path, value] of english) put(path, value)
  for (const [path, value] of Object.entries(words)) put(path, value)
  shown = code
  document.documentElement.lang = code
  localStorage.setItem(Key, code)
  for (const listener of listeners) listener()
}

/** The language chosen before. Without its file the app starts in English. */
export async function startLanguage(): Promise<void> {
  const code = localStorage.getItem(Key)
  if (code && code !== 'en' && code in Languages) await setLanguage(code).catch(() => undefined)
}

export function onLanguage(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
