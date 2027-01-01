/** A passage as a picture, like the quote card of Android (QuoteShareCard.kt). It is drawn here and sent nowhere. */
import { useEffect, useRef, useState } from 'preact/hooks'
import type { Book } from '../library/books.ts'
import type { Covers } from '../library/covers.ts'
import { shownColor } from '../theme.ts'
import { text } from '../text.ts'
import { useLibrary } from './books.tsx'
import { Chips, Problem, saveBlob, Status, useWork } from './parts.tsx'

const words = text.share
const Key = 'vayana.quote'
const Width = 1080
const Heights = { SQUARE: 1080, PORTRAIT: 1350, STORY: 1920 } as const
const Fonts = { SERIF: 'Georgia, "Times New Roman", serif', SANS: 'system-ui, "Segoe UI", Roboto, sans-serif', MONO: 'ui-monospace, Consolas, Menlo, monospace' } as const
/** Ground, text, soft text and accent. */
const Palettes = {
  PAPER: ['#f7f1e6', '#231f1a', '#6b7280', '#4a7041'], SEPIA: ['#eed3a3', '#2b2115', '#8a5a2b', '#8a5a2b'], ROSE: ['#f7e8ea', '#2b181d', '#6b7280', '#9c3d54'],
  FOREST: ['#2a3f23', '#f5f0e8', '#c8dcc3', '#6f9a64'], MIDNIGHT: ['#131c27', '#f8f4ec', '#8a9bb0', '#5de8e0'], INK: ['#080d13', '#ffffff', '#8a9bb0', '#e8e0d0'],
} as const
const appColors = () => [shownColor('page'), shownColor('ink'), shownColor('soft-ink'), shownColor('accent')] as const

interface Look {
  layout: 'CLASSIC' | 'CENTERED' | 'MINIMAL' | 'BACKDROP'; shape: keyof typeof Heights; palette: keyof typeof Palettes | 'APP'; font: keyof typeof Fonts
  italic: boolean; cover: boolean; mark: boolean; title: boolean; author: boolean; series: boolean; tagline: boolean
}
const first: Look = {
  layout: 'CLASSIC', shape: 'SQUARE', palette: 'APP', font: 'SERIF', italic: false, cover: false, mark: true, title: true, author: true, series: true, tagline: true,
}
function savedLook(): Look {
  try {
    const { layout, shape, palette, font, ...flags } = { ...first, ...JSON.parse(localStorage.getItem(Key)!) }
    if (layout in words.layouts && shape in Heights && palette in words.palettes && font in Fonts) return { layout, shape, palette, font, ...flags }
  } catch {
    // Nothing saved yet.
  }
  return first
}

/** Breaks [passage] into lines. A word too long for one is cut. */
function linesOf(context: CanvasRenderingContext2D, passage: string, width: number): string[] {
  return passage.split('\n').flatMap(paragraph => {
    const lines: string[] = []
    let line = ''
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const longer = line ? `${line} ${word}` : word
      if (context.measureText(longer).width <= width) {
        line = longer
        continue
      }
      if (line) lines.push(line)
      line = ''
      for (const letter of word) {
        if (context.measureText(line + letter).width > width) {
          lines.push(line)
          line = ''
        }
        line += letter
      }
    }
    return [...lines, line]
  })
}

export interface Card { passage: string; title?: string; author?: string; series?: string }

function draw(canvas: HTMLCanvasElement, { passage, title, author, series }: Card, look: Look, cover: ImageBitmap | null): void {
  const height = Heights[look.shape]
  canvas.width = Width
  canvas.height = height
  const context = canvas.getContext('2d')!
  const [ground, ink, soft, accent] = look.palette === 'APP' ? appColors() : Palettes[look.palette]
  const family = Fonts[look.font]
  const edge = 96
  context.fillStyle = ground
  context.fillRect(0, 0, Width, height)
  if (look.layout === 'BACKDROP' && cover) {
    const scale = Math.max(Width / cover.width, height / cover.height)
    context.globalAlpha = 0.22
    context.drawImage(cover, (Width - cover.width * scale) / 2, (height - cover.height * scale) / 2, cover.width * scale, cover.height * scale)
    context.globalAlpha = 1
  }
  const centered = look.layout === 'CENTERED'
  context.textAlign = centered ? 'center' : 'left'
  const x = centered ? Width / 2 : edge
  const write = (line: string, y: number, font: string, color: string, width = Width - 2 * edge) => {
    context.font = font
    context.fillStyle = color
    let shown = line
    while (shown.length > 1 && context.measureText(shown).width > width) shown = `${shown.replace(/…$/, '').slice(0, -1).trimEnd()}…`
    context.fillText(shown, x, y)
  }

  let bottom = height - edge
  if (look.tagline) {
    write(`${words.watermark} · ${words.tagline}`, bottom, `28px ${Fonts.SANS}`, soft)
    bottom -= 76
  }
  const about: [string, string, string][] = []
  if (look.title && title) about.push([title, `600 38px ${family}`, ink])
  if (look.series && series) about.push([series, `30px ${Fonts.SANS}`, soft])
  if (look.author && author) about.push([author, `32px ${Fonts.SANS}`, soft])
  if (look.layout === 'MINIMAL' && about.length > 1) about.splice(0, about.length, [about.map(([line]) => line).join(' · '), `32px ${Fonts.SANS}`, soft])
  const withCover = look.cover && cover && look.layout !== 'MINIMAL' && look.layout !== 'BACKDROP'
  const coverHeight = withCover ? 200 : 0
  const coverWidth = withCover ? Math.min(coverHeight * cover.width / cover.height, 200) : 0
  const aboutHeight = Math.max(about.length * 50, centered ? 0 : coverHeight)
  let y = bottom - aboutHeight + 38
  const aside = centered || !about.length ? 0 : withCover ? coverWidth + 32 : look.layout === 'MINIMAL' ? 0 : 28
  if (withCover && !centered) context.drawImage(cover, edge, bottom - aboutHeight, coverWidth, coverHeight)
  else if (aside) {
    context.fillStyle = accent
    context.fillRect(edge, bottom - aboutHeight, 6, about.length * 50)
  }
  context.save()
  context.translate(aside, 0)
  for (const [line, font, color] of about) {
    write(line, y, font, color, Width - 2 * edge - aside)
    y += 50
  }
  context.restore()

  let top: number = edge
  if (withCover && centered) {
    context.drawImage(cover, (Width - coverWidth) / 2, top, coverWidth, coverHeight)
    top += coverHeight + 40
  }
  if (look.mark && look.layout !== 'MINIMAL') {
    context.font = `160px ${Fonts.SERIF}`
    context.fillStyle = accent
    context.fillText('“', centered ? x : edge - 8, top + 118)
    top += 100
  }
  const room = bottom - aboutHeight - (about.length ? 56 : 0) - top
  let size = look.layout === 'MINIMAL' ? 84 : 68
  let lines: string[]
  for (;; size -= 2) {
    context.font = `${look.italic ? 'italic ' : ''}${size}px ${family}`
    lines = linesOf(context, passage, Width - 2 * edge)
    if (lines.length * size * 1.4 <= room || size <= 20) break
  }
  const most = Math.max(Math.floor(room / (size * 1.4)), 1)
  if (lines.length > most) lines = [...lines.slice(0, most - 1), `${lines[most - 1]}…`]
  context.fillStyle = ink
  const start = top + (room - lines.length * size * 1.4) / 2 + size
  lines.forEach((line, index) => context.fillText(line, x, start + index * size * 1.4))
}

const MostLetters = 2_000

/** The cover of [book], to draw with. Null when it cannot be had now. */
export async function coverPicture(covers: Covers, book: Book, signal: AbortSignal): Promise<ImageBitmap | null> {
  const address = book.cover && await covers.load(book.cover, signal)
  if (!address) return null
  // Through an image: the policy of the app allows them from here, and it is one already.
  const image = new Image()
  image.src = address
  await image.decode()
  return createImageBitmap(image)
}

/** Closing the system's own window is no failure. */
const share = (data: ShareData) => navigator.share(data).catch((error: Error) => { if (error.name !== 'AbortError') throw error })
export const canSharePictures = () => typeof navigator.canShare === 'function' && navigator.canShare({ files: [new File([''], 'x.png', { type: 'image/png' })] })
/** Hands the picture to the system, or saves it where that cannot be done. True when it was saved. */
export async function sharePicture(canvas: HTMLCanvasElement, name: string): Promise<boolean> {
  const file = await new Promise<File>((resolve, reject) => canvas.toBlob(blob =>
    blob ? resolve(new File([blob], `${name}.png`, { type: 'image/png' })) : reject(new Error('The picture could not be drawn')), 'image/png'))
  if (!canSharePictures()) {
    saveBlob(file.name, file)
    return true
  }
  await share({ files: [file] })
  return false
}

/** [book] gives the cover and the lines about it. */
export function ShareCard({ card, book, asText }: { card: Card; book?: Book; asText: string }) {
  const { covers } = useLibrary()
  const canvas = useRef<HTMLCanvasElement>(null)
  const [look, setLook] = useState(savedLook)
  const [passage, setPassage] = useState(card.passage.slice(0, MostLetters))
  const [cover, setCover] = useState<ImageBitmap | null>(null)
  const [done, setDone] = useState('')
  const { problem, run } = useWork()
  const change = (changes: Partial<Look>) => {
    const next = { ...look, ...changes }
    localStorage.setItem(Key, JSON.stringify(next))
    setLook(next)
  }
  useEffect(() => {
    if (!book?.cover) return
    const gone = new AbortController()
    void coverPicture(covers, book, gone.signal).then(bitmap => { if (!gone.signal.aborted) setCover(bitmap) }).catch(() => undefined)
    return () => gone.abort()
  }, [])
  const shown: Card = { ...card, passage: passage.trim() || card.passage }
  useEffect(() => draw(canvas.current!, shown, look, cover), [passage, look, cover])

  const options = <T extends string>(names: Record<T, string>) => Object.entries(names) as [string, string][]
  const flags = [
    ['cover', words.cover, cover], ['mark', words.mark, true], ['title', words.bookTitle, card.title], ['author', words.author, card.author],
    ['series', words.series, card.series], ['tagline', words.taglineName, true],
  ] as const
  return (
    <div class="share-card">
      <canvas ref={canvas} role="img" aria-label={words.preview} />
      <div class="field">
        <label for="share-text">{words.text}</label>
        <textarea id="share-text" rows={3} maxLength={MostLetters} value={passage} onInput={event => setPassage(event.currentTarget.value)} />
      </div>
      <p class="label">{words.layout}</p>
      <Chips label={words.layout} value={look.layout} options={options(words.layouts)} onChange={layout => change({ layout: layout as Look['layout'] })} />
      <p class="label">{words.shape}</p>
      <Chips joined label={words.shape} value={look.shape} options={options(words.shapes)} onChange={shape => change({ shape: shape as Look['shape'] })} />
      <p class="label">{words.colors}</p>
      <Chips label={words.colors} value={look.palette} options={options(words.palettes)} onChange={palette => change({ palette: palette as Look['palette'] })} />
      <p class="label">{words.font}</p>
      <Chips label={words.font} value={look.font} options={options(text.appearance.fonts)} onChange={font => change({ font: font as Look['font'] })} />
      <fieldset class="shown">
        <legend>{words.include}</legend>
        <label><input type="checkbox" checked={look.italic} onChange={() => change({ italic: !look.italic })} /> {words.italic}</label>
        {flags.map(([name, label, there]) => there && (
          <label key={name}><input type="checkbox" checked={look[name]} onChange={() => change({ [name]: !look[name] })} /> {label}</label>
        ))}
      </fieldset>
      <div class="actions">
        <button type="button" onClick={() => void run(async () => {
          if (await sharePicture(canvas.current!, words.file)) setDone(words.saved)
        })}>{canSharePictures() ? words.shareImage : words.saveImage}</button>
        <button type="button" class="quiet" onClick={() => void run(async () => {
          const passageNow = asText.replace(card.passage, () => shown.passage)
          if (typeof navigator.share === 'function') return share({ text: passageNow })
          await navigator.clipboard.writeText(passageNow)
          setDone(words.copied)
        })}>{typeof navigator.share === 'function' ? words.shareText : words.copyText}</button>
      </div>
      <Status>{done}</Status>
      <Problem error={problem} />
    </div>
  )
}

export const quoteCard = (book: Book, passage: string) => ({
  book, card: { passage, title: book.title, author: book.author, series: book.series && text.book.series(book.series, book.seriesNumber) },
  asText: `“${passage}”\n— ${[book.author, book.title].filter(Boolean).join(', ')}`,
})
