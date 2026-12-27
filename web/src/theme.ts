/** Light, dark or as the device has it, for the app's own screens and for books whose theme is "System". */
import { useEffect, useState } from 'preact/hooks'

export const AppThemes = ['system', 'light', 'dark', 'amoled'] as const
export type AppTheme = typeof AppThemes[number]
const Key = 'vayana.theme'
const listeners = new Set<() => void>()
const system = matchMedia('(prefers-color-scheme: dark)')

export function appTheme(): AppTheme {
  const saved = localStorage.getItem(Key)
  return AppThemes.find(theme => theme === saved) ?? 'system'
}
export const isDark = () => appTheme() === 'system' ? system.matches : appTheme() !== 'light'

/** Before the first screen is drawn, so that it does not flash. */
export function applyTheme(): void {
  const theme = appTheme()
  if (theme === 'system') delete document.documentElement.dataset.theme
  else document.documentElement.dataset.theme = theme
  // The bar of a phone's browser. Its colours are those of the panels in style.css.
  for (const [index, bar] of [...document.querySelectorAll<HTMLMetaElement>('meta[name=theme-color]')].entries()) {
    bar.content = theme === 'amoled' ? '#000000' : theme === 'light' || (theme === 'system' && index === 0) ? '#e9efec' : '#1a211f'
  }
}
export function setTheme(theme: AppTheme): void {
  localStorage.setItem(Key, theme)
  applyTheme()
  for (const listener of listeners) listener()
}

export function useDark(): boolean {
  const [dark, setDark] = useState(isDark)
  useEffect(() => {
    const changed = () => setDark(isDark())
    listeners.add(changed)
    system.addEventListener('change', changed)
    return () => {
      listeners.delete(changed)
      system.removeEventListener('change', changed)
    }
  }, [])
  return dark
}
