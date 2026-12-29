/** The colour, and light, dark or as the device has it, for the app's own screens and for books whose theme is "System". */
import { useEffect, useState } from 'preact/hooks'

export const AppThemes = ['system', 'light', 'dark', 'amoled'] as const
export type AppTheme = typeof AppThemes[number]
const Key = 'vayana.theme'
/** Every one has a light and a dark version, in style.css. */
export const AppColors = ['teal', 'blue', 'violet', 'rose', 'amber', 'green', 'graphite'] as const
export type AppColor = typeof AppColors[number]
const ColorKey = 'vayana.color'
/** The icon of the installed app. By itself, as it is seen beside those of other apps. */
const IconKey = 'vayana.icon'
/** As in the settings of Android. */
export const Motions = ['full', 'reduced', 'off'] as const
export type Motion = typeof Motions[number]
const MotionKey = 'vayana.motion'
/** The letters of the app itself. Android has the first two. The styles have the rest. */
export const AppFonts = ['sans', 'mono', 'inter', 'manrope', 'literata', 'libron'] as const
export type AppFont = typeof AppFonts[number]
const FontKey = 'vayana.font'
export const TextSizes = ['small', 'normal', 'large', 'larger'] as const
export type TextSize = typeof TextSizes[number]
const SizeKey = 'vayana.size'
const LabelsKey = 'vayana.labels'
export const DateStyles = ['SYSTEM', 'DAY_FIRST', 'MONTH_FIRST', 'ISO'] as const
export type DateStyle = typeof DateStyles[number]
const DatesKey = 'vayana.dates'
const calm = matchMedia('(prefers-reduced-motion: reduce)')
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
/** What the device asks for, until something is chosen here. */
export function appMotion(): Motion {
  const saved = localStorage.getItem(MotionKey)
  return Motions.find(motion => motion === saved) ?? (calm.matches ? 'reduced' : 'full')
}
export function appFont(): AppFont {
  const saved = localStorage.getItem(FontKey)
  return AppFonts.find(font => font === saved) ?? 'sans'
}
export function textSize(): TextSize {
  const saved = localStorage.getItem(SizeKey)
  return TextSizes.find(size => size === saved) ?? 'normal'
}
/** Whether the menu has words below its icons. */
export const menuLabels = () => localStorage.getItem(LabelsKey) !== 'off'
let syncedDates: unknown
/** What is chosen on Android holds until something is chosen here. */
export const useDatesOf = (settings: Readonly<Record<string, unknown>> | undefined) => { syncedDates = settings?.['appearance.date_format'] }
export function dateStyle(): DateStyle {
  const saved = localStorage.getItem(DatesKey) ?? syncedDates
  return DateStyles.find(style => style === saved) ?? 'SYSTEM'
}
export function appIcon(): AppColor {
  const saved = localStorage.getItem(IconKey)
  return AppColors.find(color => color === saved) ?? 'teal'
}
/**
 * Drawn by scripts/icons.mjs. Teal is in index.html, and has no colour in its name. Not in a folder named icons: many
 * Apache hosts serve their own pictures at that address.
 */
export const iconFile = (color: AppColor, end = '.svg') => `${import.meta.env.BASE_URL}app-icons/icon${color === 'teal' ? '' : `-${color}`}${end}`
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
  document.documentElement.dataset.motion = appMotion()
  document.documentElement.dataset.font = appFont()
  document.documentElement.dataset.size = textSize()
  document.documentElement.dataset.labels = menuLabels() ? 'on' : 'off'
  // The bar of a phone's browser, like the panels.
  for (const [index, bar] of [...document.querySelectorAll<HTMLMetaElement>('meta[name=theme-color]')].entries()) {
    bar.content = theme === 'amoled' ? '#000000' : shownColor('panel', theme === 'light' || (theme === 'system' && index === 0) ? 'light' : 'dark')
  }
  applyIcon()
}
/** What the browser reads when it installs the app, or looks whether an installed one has changed. */
function applyIcon(): void {
  const icon = appIcon()
  const link = (rel: string, address: string) => document.querySelector(`link[rel=${rel}]`)?.setAttribute('href', address)
  link('manifest', `${import.meta.env.BASE_URL}manifests/manifest${icon === 'teal' ? '' : `-${icon}`}.webmanifest`)
  link('icon', iconFile(icon))
  link('apple-touch-icon', iconFile(icon, '-180.png'))
}
export const setIcon = (color: AppColor) => keep(IconKey, color)
export const setMotion = (motion: Motion) => keep(MotionKey, motion)
export const setFont = (font: AppFont) => keep(FontKey, font)
export const setTextSize = (size: TextSize) => keep(SizeKey, size)
export const setMenuLabels = (shown: boolean) => keep(LabelsKey, shown ? 'on' : 'off')
export const setDateStyle = (style: DateStyle) => keep(DatesKey, style)
export const setTheme = (theme: AppTheme) => keep(Key, theme)
export const setColor = (color: AppColor) => keep(ColorKey, color)
function keep(key: string, value: string): void {
  localStorage.setItem(key, value)
  readTheme()
}
/** Once what is stored has changed, or been cleared. */
export function readTheme(): void {
  applyTheme()
  for (const listener of listeners) listener()
}
calm.addEventListener('change', readTheme)

export function onTheme(listener: () => void): void { listeners.add(listener) }
/** While a book is open the bar of the system goes with its page. Null: as the app itself again. */
export function colorBars(color: string | null): void {
  document.body.style.background = color ?? ''
  if (!color) return applyTheme()
  for (const bar of document.querySelectorAll<HTMLMetaElement>('meta[name=theme-color]')) bar.content = color
}

/** What is chosen, on every part of the page that shows it. */
const chosenNow = () => [appTheme(), appColor(), appIcon(), appMotion(), appFont(), textSize(), menuLabels(), dateStyle()] as const
export function useTheme() {
  const [chosen, setChosen] = useState(chosenNow)
  useEffect(() => {
    const changed = () => setChosen(chosenNow())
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
