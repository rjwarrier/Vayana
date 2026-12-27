/** What was chosen for reading in this browser. */
import type { Preset } from '../library/plans.ts'
import type { ReaderSettings } from '../reader/style.ts'

export const SettingsKey = 'vayana.reader'
const PresetsKey = 'vayana.reader.presets'
const MostPresets = 20

export function stored(key: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key)!)
    return typeof value === 'object' && value !== null ? value as Record<string, unknown> : {}
  } catch {
    return {}
  }
}

/** The presets of this browser. Those of Android come with its settings and are changed there. */
export const ownPresets = (): Preset[] => Object.entries(stored(PresetsKey)).flatMap(([name, style]) =>
  style && typeof style === 'object' ? [{ id: `own:${name}`, name, style }] : [])
const keepPresets = (all: Preset[]) =>
  localStorage.setItem(PresetsKey, JSON.stringify(Object.fromEntries(all.slice(-MostPresets).map(({ name, style }) => [name, style]))))
/** What a preset of Android has too. One of the same name is replaced. */
export function savePreset(name: string, { fontSize, lineHeight, font, margin, left, right, theme, bold, align, hyphens, bookFonts }: ReaderSettings): void {
  const style = { fontSize, lineHeight, font, margin, left, right, theme, bold, align, hyphens, bookFonts }
  keepPresets([...ownPresets().filter(one => one.name !== name), { id: '', name, style }])
}
export const removePreset = (name: string) => keepPresets(ownPresets().filter(one => one.name !== name))
