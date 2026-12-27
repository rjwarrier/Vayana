/** How a book looks: Android's reader settings, themes (Palette.kt) and page styles (FoliateBookEngine.applyStyle). */
import type { JsonRecord } from '../sync/snapshot.ts'

export const Themes = {
  LIGHT: ['#ffffff', '#172033'], PAPER: ['#f7f1e6', '#231f1a'], SEPIA: ['#eed3a3', '#2b2115'],
  MINT: ['#e5f3ea', '#14251d'], SKY: ['#e7f0fa', '#142133'], ROSE: ['#f7e8ea', '#2b181d'],
  DARK: ['#111827', '#f8f4ec'], OLED: ['#000000', '#ededed'],
} as const
const ThemeNames = ['SYSTEM', 'LIGHT', 'PAPER', 'SEPIA', 'MINT', 'SKY', 'ROSE', 'DARK', 'OLED'] as const
const Families = { SERIF: "'Libron', serif", SANS: 'sans-serif', MONO: 'monospace' } as const

export interface ReaderSettings {
  theme: typeof ThemeNames[number]
  fontSize: number
  lineHeight: number
  font: keyof typeof Families
  /** Percent of the width, on each side. */
  margin: number
  bookFonts: boolean
  align: 'BOOK' | 'JUSTIFIED' | 'LEFT' | 'CENTER' | 'RIGHT'
  hyphens: 'BOOK' | 'ON' | 'OFF'
  bold: boolean
  bionic: boolean
  slide: boolean
  cropMargins: boolean
  fitWidth: boolean
  /** Only for this browser: phones show one column anyway. */
  oneColumn: boolean
  letterKeys: boolean
  /** Above and below the text, in pixels. The small signs of the reader lie there. */
  top: number
  bottom: number
  /** Whether changing one of the two changes both. */
  linked: boolean
  showHeader: boolean
  showFooter: boolean
  autoHide: boolean
  keepAwake: boolean
  /** On a wide screen, the notes can be beside the book. */
  notesBeside: boolean
  notesOpen: boolean
  /** An amber tint for the night, in percent. */
  warm: number
  /** Whether the time left goes by how fast this reader is. */
  personalPace: boolean
  /** Of the pages of a PDF, clockwise. */
  rotation: number
}

export const Ranges = {
  fontSize: { min: 80, max: 250, step: 5 }, lineHeight: { min: 1.2, max: 4, step: 0.1 }, margin: { min: 0, max: 24, step: 2 },
  top: { min: 16, max: 160, step: 4 }, bottom: { min: 16, max: 160, step: 4 }, warm: { min: 0, max: 60, step: 5 },
} as const

const oneOf = <T extends string>(allowed: readonly T[], fallback: T) => (value: unknown): T =>
  allowed.includes(value as T) ? value as T : fallback
const within = (range: { min: number; max: number }, fallback: number) => (value: unknown) => {
  const number = typeof value === 'string' && value ? Number(value) : value
  return typeof number === 'number' && Number.isFinite(number) ? Math.min(Math.max(number, range.min), range.max) : fallback
}
const flag = (fallback: boolean) => (value: unknown) => value === undefined ? fallback : value === true || value === 'true'

/** How each setting is called on Android, and how to read it. Synced settings are all text. */
const Known: { [K in keyof ReaderSettings]: [key: string | null, read: (value: unknown) => ReaderSettings[K]] } = {
  theme: ['reader.theme', oneOf(ThemeNames, 'SYSTEM')],
  fontSize: ['reader.font_size_percent', within(Ranges.fontSize, 100)],
  lineHeight: ['reader.line_height', within(Ranges.lineHeight, 1.5)],
  font: ['reader.font_family', oneOf(['SERIF', 'SANS', 'MONO'], 'SERIF')],
  margin: ['reader.side_margin_percent', within(Ranges.margin, 10)],
  bookFonts: ['reader.publisher_styles', flag(true)],
  align: ['reader.text_align', oneOf(['BOOK', 'JUSTIFIED', 'LEFT', 'CENTER', 'RIGHT'], 'BOOK')],
  hyphens: ['reader.hyphenation', oneOf(['BOOK', 'ON', 'OFF'], 'BOOK')],
  bold: ['reader.bolder_text', flag(false)],
  bionic: ['reader.bionic_reading', flag(false)],
  slide: ['reader.page_turn_animation', flag(true)],
  cropMargins: ['reader.pdf_crop_margins', flag(false)],
  fitWidth: ['reader.pdf_fit_width', flag(false)],
  oneColumn: [null, flag(false)],
  letterKeys: [null, flag(true)],
  top: ['reader.top_margin_dp', within(Ranges.top, 48)],
  bottom: ['reader.bottom_margin_dp', within(Ranges.bottom, 48)],
  linked: ['reader.link_vertical_margins', flag(true)],
  showHeader: ['reader.show_headers', flag(true)],
  showFooter: ['reader.show_footer', flag(true)],
  autoHide: ['reader.auto_hide_indicators', flag(true)],
  keepAwake: ['reader.keep_awake', flag(false)],
  notesBeside: ['appearance.landscape_two_column_layout', flag(true)],
  notesOpen: [null, flag(true)],
  warm: ['reader.warm_light_percent', within(Ranges.warm, 0)],
  personalPace: ['reader.personal_pace', flag(true)],
  rotation: [null, value => [90, 180, 270].includes(value as number) ? value as number : 0],
}

/** Android's settings, with those the user changed in this browser on top. */
export function readerSettings(synced: JsonRecord, own: Partial<Record<keyof ReaderSettings, unknown>>): ReaderSettings {
  return Object.fromEntries(Object.entries(Known).map(([name, [key, read]]) => {
    const changed = own[name as keyof ReaderSettings]
    return [name, read(changed !== undefined ? changed : key ? synced[key] : undefined)]
  })) as unknown as ReaderSettings
}

export interface PageColors { background: string; ink: string; dark: boolean }

/** SYSTEM is Paper by day and Dark by night, as on Android. */
export function pageColors(theme: ReaderSettings['theme'], darkSystem: boolean): PageColors {
  const [background, ink] = Themes[theme === 'SYSTEM' ? darkSystem ? 'DARK' : 'PAPER' : theme]
  return { background, ink, dark: background === Themes.DARK[0] || background === Themes.OLED[0] }
}

/** Not the paragraphs that the book itself centres or aligns by hand. */
const Paragraphs = "body p:not([align]):not([style*='text-align']):not(.center):not(.centre):not(.centered):not(.right):not(.poem)"
const Boxes = 'div,p,span,section,article,aside,blockquote,li,ul,ol,dl,dt,dd,table,thead,tbody,tr,td,th,'
  + 'pre,code,figure,figcaption,header,footer,main,nav,h1,h2,h3,h4,h5,h6,a,em,strong,i,b,small,sup,sub,mark,cite'

/** [fonts] is the address of the folder that holds the reader's own font. */
export function bookCss(settings: ReaderSettings, { background, ink, dark }: PageColors, fonts: string): string {
  const face = (file: string, weight: number, style: string) =>
    `@font-face{font-family:'Libron';src:url('${fonts}Libron-${file}.ttf');font-weight:${weight};font-style:${style};font-display:swap;}`
  return [
    face('Regular', 400, 'normal'), face('Bold', 700, 'normal'), face('Italic', 400, 'italic'), face('BoldItalic', 700, 'italic'),
    `html{background:${background} !important;}`,
    `body{background:${background} !important;color:${ink} !important;font-size:${settings.fontSize}% !important;`
      + `line-height:${settings.lineHeight} !important;box-sizing:border-box !important;font-family:${Families[settings.font]} !important;}`,
    'body p,body div,body span,body li,body blockquote,body dd,body dt,body a,body em,body strong{line-height:inherit !important;}',
    !settings.bookFonts && 'body p,body div,body span,body li,body blockquote,body dd,body dt,body a,body em,body strong,'
      + 'body h1,body h2,body h3,body h4,body h5,body h6{font-family:inherit !important;}'
      + 'body p,body li,body blockquote,body dd,body dt{font-size:inherit !important;}',
    // A book may set dark text itself, which cannot be read on a dark page.
    dark && `body *{color:inherit !important;}body :where(${Boxes}){background-color:transparent !important;}`,
    settings.bold && 'body{-webkit-text-stroke:0.4px currentColor !important;}',
    settings.align !== 'BOOK' && `${Paragraphs},body li,body blockquote p{text-align:${
      settings.align === 'JUSTIFIED' ? 'justify' : settings.align.toLowerCase()} !important;}`,
    settings.hyphens !== 'BOOK' &&
      `body,body *{-webkit-hyphens:${settings.hyphens === 'ON' ? 'auto' : 'none'} !important;hyphens:${settings.hyphens === 'ON' ? 'auto' : 'none'} !important;}`,
  ].filter(Boolean).join('')
}
