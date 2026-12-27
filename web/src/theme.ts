/** The colour, and light, dark or as the device has it, for the app's own screens and for books whose theme is "System". */
import { useEffect, useState } from 'preact/hooks'

export const AppThemes = ['system', 'light', 'dark', 'amoled'] as const
export type AppTheme = typeof AppThemes[number]
const Key = 'vayana.theme'
/** Every one has a light and a dark version, in style.css. */
export const AppColors = ['teal', 'blue', 'violet', 'rose', 'amber', 'green', 'graphite'] as const
export type AppColor = typeof AppColors[number]
const ColorKey = 'vayana.color'
const listeners = new Set<() => void>()
const system = matchMedia('(prefers-color-scheme: dark)')

export function appTheme(): AppTheme {
  const saved = localStorage.getItem(Key)
  return AppThemes.find(theme => theme === saved) ?? 'system'
}
export function appColor(): AppColor {
  const saved = localStorage.getItem(ColorKey)
  return AppColors.find(color => color === saved) ?? 'teal'
}
/** A colour of style.css as it is now, for where styles do not reach. */
export function shownColor(name: 'page' | 'ink' | 'soft-ink' | 'panel' | 'accent', scheme = ''): string {
  const probe = document.createElement('i')
  probe.style.cssText = `color: var(--${name}); color-scheme: ${scheme}`
  document.documentElement.append(probe)
  const { color } = getComputedStyle(probe)
  probe.remove()
  return color
}
export const isDark = () => appTheme() === 'system' ? system.matches : appTheme() !== 'light'

/** Before the first screen is drawn, so that it does not flash. */
export function applyTheme(): void {
  const theme = appTheme()
  if (theme === 'system') delete document.documentElement.dataset.theme
  else document.documentElement.dataset.theme = theme
  document.documentElement.dataset.color = appColor()
  // The bar of a phone's browser, like the panels.
  for (const [index, bar] of [...document.querySelectorAll<HTMLMetaElement>('meta[name=theme-color]')].entries()) {
    bar.content = theme === 'amoled' ? '#000000' : shownColor('panel', theme === 'light' || (theme === 'system' && index === 0) ? 'light' : 'dark')
  }
}
export const setTheme = (theme: AppTheme) => keep(Key, theme)
export const setColor = (color: AppColor) => keep(ColorKey, color)
function keep(key: string, value: string): void {
  localStorage.setItem(key, value)
  applyTheme()
  for (const listener of listeners) listener()
}

/** What is chosen, on every part of the page that shows it. */
export function useTheme(): [AppTheme, AppColor] {
  const [chosen, setChosen] = useState<[AppTheme, AppColor]>(() => [appTheme(), appColor()])
  useEffect(() => {
    const changed = () => setChosen([appTheme(), appColor()])
    listeners.add(changed)
    return () => { listeners.delete(changed) }
  }, [])
  return chosen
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
