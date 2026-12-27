/** How a book looks: Android's reader settings, themes (Palette.kt) and page styles (FoliateBookEngine.applyStyle). */
import type { OwnFamily } from '../fonts.ts'
import type { JsonRecord } from '../sync/snapshot.ts'

export const Themes = {
  LIGHT: ['#ffffff', '#172033'], PAPER: ['#f7f1e6', '#231f1a'], SEPIA: ['#eed3a3', '#2b2115'],
  MINT: ['#e5f3ea', '#14251d'], SKY: ['#e7f0fa', '#142133'], ROSE: ['#f7e8ea', '#2b181d'],
  DARK: ['#111827', '#f8f4ec'], OLED: ['#000000', '#ededed'],
} as const
const ThemeNames = ['SYSTEM', 'LIGHT', 'PAPER', 'SEPIA', 'MINT', 'SKY', 'ROSE', 'DARK', 'OLED'] as const
/** The first three are Android's. The files of the others are in public/fonts. */
export const Families = {
  SERIF: "'Libron', serif", SANS: 'sans-serif', MONO: 'monospace',
  LITERATA: "'Literata', serif", INTER: "'Inter', sans-serif", MANROPE: "'Manrope', sans-serif", JETBRAINS: "'JetBrains Mono', monospace",
} as const
const Files = { LITERATA: ['Literata', 'Literata'], INTER: ['Inter', 'Inter'], MANROPE: ['Manrope', 'Manrope'], JETBRAINS: ['JetBrains Mono', 'JetBrainsMono'] } as const
export type BuiltInFont = keyof typeof Families
/** Before the name of a font of the user's own. */
const Own = 'own:'
export const ownFont = (family: string) => `${Own}${family}` as const
const readFont = (value: unknown): ReaderSettings['font'] =>
  typeof value === 'string' && (value.startsWith(Own) || Object.hasOwn(Families, value)) ? value as ReaderSettings['font'] : 'SERIF'
/** Null for a font that is built in, or that this browser does not have. */
export const ownFamily = (font: ReaderSettings['font'], own: readonly OwnFamily[]) => own.find(({ family }) => font === ownFont(family)) ?? null

export interface ReaderSettings {
  theme: typeof ThemeNames[number]
  fontSize: number
  lineHeight: number
  font: BuiltInFont | `own:${string}`
  /** Android's, in percent of the width on each side. The page has some space beside that. Used until [left] and [right] are set. */
  margin: number
  /** Beside the text, in pixels. */
  left: number | null
  right: number | null
  linkedSides: boolean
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
  /** Opens books without the bars of the browser. */
  fullScreen: boolean
  /** Whether the sides of the page turn it when tapped. */
  taps: 'THREE_ZONE' | 'SWIPE_ONLY'
  /** Selecting is highlighting. */
  autoMark: boolean
  /** On a wide screen, the notes can be beside the book. */
  notesBeside: boolean
  notesOpen: boolean
  /** An amber tint for the night, in percent. */
  warm: number
  /** In percent of what the screen gives. A page cannot make it brighter. */
  brightness: number
  /** Whether the time left goes by how fast this reader is. */
  personalPace: boolean
  /** Of the pages of a PDF, clockwise. */
  rotation: number
}

export const Ranges = {
  fontSize: { min: 80, max: 250, step: 5 }, lineHeight: { min: 1.2, max: 4, step: 0.1 }, margin: { min: 0, max: 24, step: 2 },
  left: { min: 0, max: 400, step: 4 }, right: { min: 0, max: 400, step: 4 },
  top: { min: 16, max: 160, step: 4 }, bottom: { min: 16, max: 160, step: 4 }, warm: { min: 0, max: 60, step: 5 },
  brightness: { min: 20, max: 100, step: 5 },
} as const

const oneOf = <T extends string>(allowed: readonly T[], fallback: T) => (value: unknown): T =>
  allowed.includes(value as T) ? value as T : fallback
const within = (range: { min: number; max: number }, fallback: number) => (value: unknown) => {
  const number = typeof value === 'string' && value ? Number(value) : value
  return typeof number === 'number' && Number.isFinite(number) ? Math.min(Math.max(number, range.min), range.max) : fallback
}
const flag = (fallback: boolean) => (value: unknown) => value === undefined ? fallback : value === true || value === 'true'

const side = (value: unknown) => typeof value === 'number' ? within(Ranges.left, 0)(value) : null

/** How each setting is called on Android, and how to read it. Synced settings are all text. */
const Known: { [K in keyof ReaderSettings]: [key: string | null, read: (value: unknown) => ReaderSettings[K]] } = {
  theme: ['reader.theme', oneOf(ThemeNames, 'SYSTEM')],
  fontSize: ['reader.font_size_percent', within(Ranges.fontSize, 100)],
  lineHeight: ['reader.line_height', within(Ranges.lineHeight, 1.5)],
  font: ['reader.font_family', readFont],
  margin: ['reader.side_margin_percent', within(Ranges.margin, 10)],
  left: [null, side],
  right: [null, side],
  linkedSides: [null, flag(true)],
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
  fullScreen: [null, flag(false)],
  taps: ['reader.tap_zone_mode', oneOf(['THREE_ZONE', 'SWIPE_ONLY'], 'THREE_ZONE')],
  autoMark: ['reader.auto_mark_selection', flag(false)],
  notesBeside: ['appearance.landscape_two_column_layout', flag(true)],
  notesOpen: [null, flag(true)],
  warm: ['reader.warm_light_percent', within(Ranges.warm, 0)],
  brightness: [null, within(Ranges.brightness, 100)],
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

/** As the engine has it: neither may take more than a quarter of the page. */
export const mostBeside = (width: number) => Math.min(Math.floor(width / 4 / Ranges.left.step) * Ranges.left.step, Ranges.left.max)

/** The space beside the text now, on a page of this size. Without a choice in pixels it is what the engine makes of the percentage. */
export function sideMargins({ margin, left, right, oneColumn }: ReaderSettings, width: number, height: number): [left: number, right: number] {
  const most = mostBeside(width)
  if (left !== null && right !== null) return [Math.min(left, most), Math.min(right, most)]
  const content = Math.max(width * (1 - margin / 50), 240)
  const lying = width > height
  const column = width < 700 ? content : lying && width >= 900 ? content * 0.45 : Math.min(content, 760)
  const page = Math.min(column * (lying && !oneColumn ? 2 : 1), width * (1 - Gap))
  const beside = (width - page) / 2 + Gap / (1 - Gap) * page / 2
  const rounded = Math.min(Math.round(beside / Ranges.left.step) * Ranges.left.step, most)
  return [rounded, rounded]
}
/** Of the paginator: the part of the width that is always left free. */
const Gap = 0.07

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

/** [base] is the address of the app, whose fonts a book can use. */
export function bookCss(settings: ReaderSettings, { background, ink, dark }: PageColors, base: string, own: readonly OwnFamily[] = []): string {
  const fontFace = (name: string, url: string, weight: string | number, style: string) =>
    `@font-face{font-family:'${name}';src:url('${url}');font-weight:${weight};font-style:${style};font-display:swap;}`
  const face = (file: string, weight: number, style: string) => fontFace('Libron', `${base}engine/fonts/Libron-${file}.ttf`, weight, style)
  const chosen = ownFamily(settings.font, own)
  const file = Files[settings.font as keyof typeof Files]
  // The name of a file is the user's, and is kept out of the style. Without the font the serif one is used.
  const family = chosen ? "'Own', 'Libron', serif" : Families[settings.font as BuiltInFont] ?? Families.SERIF
  return [
    face('Regular', 400, 'normal'), face('Bold', 700, 'normal'), face('Italic', 400, 'italic'), face('BoldItalic', 700, 'italic'),
    file && fontFace(file[0], `${base}fonts/${file[1]}.woff2`, '400 700', 'normal'),
    chosen?.faces.map(({ url, weight, italic }) => fontFace('Own', url, weight, italic ? 'italic' : 'normal')).join(''),
    `html{background:${background} !important;}`,
    `body{background:${background} !important;color:${ink} !important;font-size:${settings.fontSize}% !important;`
      + `line-height:${settings.lineHeight} !important;box-sizing:border-box !important;font-family:${family} !important;}`,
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
