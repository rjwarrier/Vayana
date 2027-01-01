/** The books of a year as a picture, like LibraryYearInBooksRenderers.kt. It is drawn here and sent nowhere. */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { Book } from '../library/books.ts'
import { yearInBooks, type YearReview } from '../library/statistics.ts'
import { mosaicRows, sampleEvenly, wallGrid } from '../library/year-card.ts'
import { text } from '../text.ts'
import { useLibrary } from './books.tsx'
import { Chips, dates, Problem, Status, useWork } from './parts.tsx'
import { fill } from './reader-tools.tsx'
import { canSharePictures, coverPicture, sharePicture } from './share.tsx'

const words = text.year.card
type Layout = keyof typeof words.layouts
const Width = 1080
const MostCovers = 20
// Not Georgia: its digits hang below the line, into the words under a large number.
const [Serif, Sans] = ['Cambria, "Noto Serif", "Times New Roman", serif', 'system-ui, "Segoe UI", Roboto, sans-serif']
const Night = { ground: '#131c27', ink: '#e8e0d0', muted: '#8a9bb0', accent: '#00d4c8', line: '#2e4058', card: '#1a2430' }
const Green = { ground: '#00332e', ink: '#e9fbf7', muted: '#8fc1b8', accent: '#9ef2e5', line: '#1f5a52', card: '#0b463f' }
/** Ground and text of the books that have no cover. */
const Plain = [
  ['#3d5c33', '#f5f0e8'], ['#c9a84c', '#1a1a1a'], ['#1e2a38', '#e8e0d0'], ['#b5553c', '#fdfcfa'], ['#006a60', '#e9fbf7'],
  ['#ede9e0', '#2a3f23'], ['#456179', '#f5f0e8'], ['#7a3b4f', '#f7e8ea'], ['#e0d8cb', '#1a1a1a'], ['#2e4058', '#e2c97e'],
] as const
const monthLetter = dates({ month: 'narrow' })

interface Shown { year: YearReview; /** The first one first. */ books: Book[]; months: number[]; goal: number; covers: ReadonlyMap<string, ImageBitmap> }

function draw(canvas: HTMLCanvasElement, layout: Layout, { year, books, months, goal, covers }: Shown): void {
  const height = layout === 'MOSAIC' ? 1080 : 1920
  canvas.width = Width
  canvas.height = height
  const context = canvas.getContext('2d')!
  const colors = layout === 'STATS' ? Green : Night
  const [left, right] = [80, Width - 80]
  const cut = (line: string, width: number) => {
    if (context.measureText(line).width <= width) return line
    const letters = [...line]
    while (letters.length > 1 && context.measureText(`${letters.join('').trimEnd()}…`).width > width) letters.pop()
    return `${letters.join('').trimEnd()}…`
  }
  const write = (line: string, x: number, y: number, font: string, color: string, width = right - x) => {
    context.font = font
    context.fillStyle = color
    context.fillText(cut(line, width), x, y)
  }
  const box = (x: number, y: number, width: number, height: number, radius: number, color: string) => {
    context.fillStyle = color
    context.beginPath()
    context.roundRect(x, y, width, height, radius)
    context.fill()
  }
  /** A cover that fills its place, or its title on a colour. */
  const cover = (book: Book, x: number, y: number, width: number, height: number, size: number) => {
    context.save()
    context.beginPath()
    context.roundRect(x, y, width, height, [4, 8, 8, 4])
    context.clip()
    const picture = covers.get(book.id)
    if (picture) {
      const scale = Math.max(width / picture.width, height / picture.height)
      context.drawImage(picture, x + (width - picture.width * scale) / 2, y + (height - picture.height * scale) / 2, picture.width * scale, picture.height * scale)
    } else {
      const [ground, ink] = Plain[books.indexOf(book) % Plain.length]!
      context.fillStyle = ground
      context.fillRect(x, y, width, height)
      const [edge, small] = [size * .7, size * .55]
      const room = width - 2 * edge
      context.font = `bold ${size}px ${Serif}`
      const lines: string[] = []
      for (const word of (book.title || text.book.untitled).split(/\s+/).filter(Boolean)) {
        const longer = lines.length ? `${lines.at(-1)} ${word}` : word
        if (lines.length && (lines.length === 4 || context.measureText(longer).width <= room)) lines[lines.length - 1] = longer
        else lines.push(word)
      }
      lines.forEach((line, index) => write(line, x + edge, y + edge + size * (.85 + index * 1.14), `bold ${size}px ${Serif}`, ink, room))
      write(book.author || words.nobody, x + edge, y + height - edge, `600 ${small}px ${Sans}`, ink, room)
    }
    context.restore()
  }

  context.fillStyle = colors.ground
  context.fillRect(0, 0, Width, height)
  const count = year.finished.toLocaleString()
  const one = year.finished === 1
  const pages = books.reduce((all, book) => all + book.pages, 0)
  const paged = books.filter(book => book.pages > 0).length
  const hours = Math.floor(year.seconds / 3600).toLocaleString()
  const subtitle = [pages > 0 && `${pages.toLocaleString()} ${words.pages}`, `${hours} ${words.hours}`].filter(Boolean).join(' · ')
  const heading = `600 24px ${Sans}`
  const picked = sampleEvenly(books, MostCovers)

  if (layout === 'MOSAIC') {
    const rows = mosaicRows(picked.length)
    const tall = height / rows.length
    let at = 0
    rows.forEach((columns, row) => {
      const wide = Width / columns
      for (let column = 0; column < columns; column++) cover(picked[at++]!, column * wide, row * tall, wide, tall, 24 * Math.min(Math.max(Math.min(wide, tall) / 216, .7), 1.8))
    })
    context.globalAlpha = .94
    context.fillStyle = colors.ground
    context.fillRect(0, 330, Width, 420)
    context.globalAlpha = 1
    write(fill(words.mine, year.year), left, 396, heading, colors.accent)
    write(count, left, 530, `bold 120px ${Serif}`, colors.ink)
    const beside = left + context.measureText(count).width + 28
    write(one ? words.oneRead : words.read, beside, 490, `30px ${Serif}`, colors.ink)
    write(subtitle, beside, 530, `26px ${Serif}`, colors.muted)
    write(`Vayana · ${words.tagline}`, left, 700, `600 20px ${Sans}`, colors.muted)
    return
  }

  const foot = 1810
  context.fillStyle = colors.line
  context.fillRect(left, foot, right - left, 1)
  write('Vayana', left, foot + 50, `bold 32px ${Serif}`, colors.ink)
  write(words.tagline, left, foot + 78, `600 18px ${Sans}`, colors.muted)

  if (layout === 'WALL') {
    write(fill(words.mine, year.year), left, 155, heading, colors.accent)
    write(`${count} ${one ? words.oneBook : words.books}.`, left, 290, `bold 96px ${Serif}`, colors.ink)
    write(subtitle, left, 338, `28px ${Serif}`, colors.ink)
    const gap = 20
    const grid = wallGrid(picked.length, right - left, foot - 48 - 400, gap)
    picked.forEach((book, index) => {
      const row = Math.floor(index / grid.columns)
      const inRow = Math.min(grid.columns, picked.length - row * grid.columns)
      const start = (Width - inRow * grid.width - (inRow - 1) * gap) / 2
      cover(book, start + index % grid.columns * (grid.width + gap), 400 + row * (grid.height + gap), grid.width, grid.height, Math.min(Math.max(20 * grid.width / 168, 14), 44))
    })
    return
  }

  write(fill(words.inBooks, year.year), left, 155, heading, colors.accent)
  write(count, left, 480, `bold 220px ${Serif}`, colors.ink)
  write(one ? words.oneReadThisYear : words.readThisYear, left, 536, `32px ${Serif}`, colors.ink)
  if (goal > 0) {
    const segments = Math.min(goal, 36)
    const filled = Math.floor(Math.min(year.finished / goal, 1) * segments)
    const step = 2 * Math.PI / segments
    context.lineWidth = 22
    for (let index = 0; index < segments; index++) {
      const start = index * step - Math.PI / 2 + (segments > 1 ? .07 : 0)
      context.strokeStyle = index < filled ? colors.accent : colors.line
      context.beginPath()
      context.arc(right - 120, 360, 102, start, start + Math.max(step - (segments > 1 ? .14 : 0), .02))
      context.stroke()
    }
    context.textAlign = 'center'
    write(text.percent(year.finished / goal), right - 120, 368, `bold 48px ${Serif}`, colors.ink, 170)
    write(words.ofGoal(goal), right - 120, 402, `600 22px ${Sans}`, colors.muted, 150)
    context.textAlign = 'left'
  }
  const { longest, topAuthor } = year
  const days = Math.round((new Date(year.year + 1, 0, 1).getTime() - new Date(year.year, 0, 1).getTime()) / 86_400_000)
  const facts = [
    [words.pages, pages > 0 ? pages.toLocaleString() : '—', paged > 0 ? fill(words.aBook, Math.round(pages / paged)) : ''],
    [words.hours, hours, fill(words.aDay, Math.floor(year.seconds / 60 / days))],
    [words.longest, longest ? longest.title || text.book.untitled : '—', longest ? `${longest.pages.toLocaleString()} ${words.pages}` : ''],
    [words.mostRead, topAuthor?.name ?? '—', topAuthor ? text.books(topAuthor.books) : ''],
  ] as const
  const wide = (right - left - 20) / 2
  facts.forEach(([name, value, about], index) => {
    const [x, y] = [left + index % 2 * (wide + 20), 700 + Math.floor(index / 2) * 220]
    box(x, y, wide, 200, 28, colors.card)
    write(name, x + 30, y + 52, `600 22px ${Sans}`, colors.muted, wide - 60)
    write(value, x + 30, y + 112, `bold 44px ${Serif}`, colors.ink, wide - 60)
    write(about, x + 30, y + 156, `24px ${Serif}`, colors.muted, wide - 60)
  })
  write(words.byMonth, left, 1260, `600 24px ${Sans}`, colors.muted)
  const slot = (right - left) / 12
  const most = Math.max(...months, 1)
  months.forEach((finished, month) => {
    const x = left + month * slot
    const tall = finished ? Math.max(finished / most * 300, 16) : 4
    box(x + 10, 1640 - tall, slot - 20, tall, Math.min(12, tall / 2), finished ? colors.accent : colors.line)
    context.textAlign = 'center'
    if (finished) write(finished.toLocaleString(), x + slot / 2, 1626 - tall, `600 24px ${Sans}`, colors.ink, slot)
    write(monthLetter(new Date(year.year, month, 1)), x + slot / 2, 1684, `600 24px ${Sans}`, finished ? colors.ink : colors.muted, slot)
    context.textAlign = 'left'
  })
}

export function YearCard({ year }: { year: YearReview }) {
  const { view, covers: source } = useLibrary()
  const canvas = useRef<HTMLCanvasElement>(null)
  const { books, months } = useMemo(() => {
    const { books, months } = yearInBooks(view, new Date())
    return { books: books.toReversed(), months }
  }, [])
  // Without a finished book there is nothing to put on a wall.
  const layouts = (Object.entries(words.layouts) as [Layout, string][]).filter(([layout]) => books.length > 0 || layout === 'STATS')
  const [layout, setLayout] = useState<Layout>(layouts[0]![0])
  const [covers, setCovers] = useState<ReadonlyMap<string, ImageBitmap>>(new Map())
  const [done, setDone] = useState('')
  const { problem, run } = useWork()
  useEffect(() => {
    const gone = new AbortController()
    for (const book of sampleEvenly(books, MostCovers)) {
      void coverPicture(source, book, gone.signal).then(picture => {
        if (picture && !gone.signal.aborted) setCovers(last => new Map(last).set(book.id, picture))
      }).catch(() => undefined)
    }
    return () => gone.abort()
  }, [])
  useEffect(() => draw(canvas.current!, layout, { year, books, months, goal: view.yearGoal, covers }), [layout, covers])
  return (
    <div class="share-card">
      <canvas ref={canvas} role="img" aria-label={words.preview(year.year, year.finished)} data-covers={covers.size} />
      <p class="label">{text.share.layout}</p>
      <Chips joined label={text.share.layout} value={layout} options={layouts} onChange={chosen => { setLayout(chosen as Layout); setDone('') }} />
      <div class="actions">
        <button type="button" onClick={() => void run(async () => {
          if (await sharePicture(canvas.current!, `${words.file}-${year.year}`)) setDone(text.share.saved)
        })}>{canSharePictures() ? text.share.shareImage : text.share.saveImage}</button>
      </div>
      <Status>{done}</Status>
      <Problem error={problem} />
    </div>
  )
}
