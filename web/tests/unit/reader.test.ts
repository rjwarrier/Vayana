import assert from 'node:assert/strict'
import { test } from 'node:test'
import { actionOf, isLetterKey } from '../../src/reader/actions.ts'
import { faceOf } from '../../src/fonts.ts'
import { bookCss, pageColors, readerSettings, sideMargins, Themes } from '../../src/reader/style.ts'

const luminance = (hex: string) => [0.2126, 0.7152, 0.0722].reduce((sum, weight, index) => {
  const value = parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16) / 255
  return sum + weight * (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
}, 0)

test('settings come from Android, then from this browser, and never from nonsense', () => {
  const synced = { 'reader.theme': 'SEPIA', 'reader.font_size_percent': '9000', 'reader.line_height': 'x', 'reader.font_family': 'WINGDINGS' }
  const settings = readerSettings(synced, {})
  const usual = readerSettings({}, {})
  assert.equal(settings.theme, 'SEPIA')
  assert.ok(settings.fontSize < 1000)
  assert.equal(settings.lineHeight, usual.lineHeight)
  assert.equal(settings.font, usual.font)
  assert.equal(readerSettings(synced, { theme: 'DARK' }).theme, 'DARK')
  assert.equal(readerSettings(synced, { theme: '}body{display:none' }).theme, usual.theme)
})

test('every theme can be read', () => {
  for (const [name, [page, ink]] of Object.entries(Themes)) {
    const [low, high] = [luminance(page), luminance(ink)].sort((a, b) => a - b)
    assert.ok((high! + 0.05) / (low! + 0.05) >= 7, name)
  }
  assert.equal(pageColors('SYSTEM', true).background, Themes.DARK[0])
  assert.equal(pageColors('SYSTEM', false).background, Themes.PAPER[0])
})

test('the style of the book follows the settings', () => {
  const css = (own: object) => bookCss(readerSettings({}, own), pageColors('DARK', false))
  assert.match(css({ fontSize: 140 }), /font-size:140%/)
  assert.match(css({ bookFonts: false }), /font-family:inherit/)
  assert.doesNotMatch(css({ bookFonts: true }), /font-family:inherit/)
})

test('a book is given the files of the chosen font, and never its name', () => {
  const own = [{ family: "It's} mine", css: 'own-0', faces: [{ weight: '400', italic: false, url: 'blob:a' }, { weight: '700', italic: true, url: 'blob:b' }] }]
  const css = (font: string) => bookCss(readerSettings({}, { font }), pageColors('PAPER', false), own)
  assert.match(css('LITERATA'), /font-family:'Vayana Literata', 'Literata', serif/)
  // The page counts are kept by this style, so it holds no address of a built-in font.
  assert.doesNotMatch(css('LITERATA') + css('SERIF'), /url\(/)
  assert.doesNotMatch(css('SERIF'), /Literata|'Own'/)
  assert.match(css("own:It's} mine"), /url\('blob:a'\);font-weight:400;.*url\('blob:b'\);font-weight:700;font-style:italic.*font-family:'Own', 'Libron', serif/)
  assert.doesNotMatch(css("own:It's} mine"), /mine/)
  assert.match(css('own:Removed'), /font-family:'Libron', serif/)
  assert.equal(readerSettings({}, { font: 'toString' }).font, 'SERIF')
})

test('side margins are Android\'s percentage until they are chosen in pixels', () => {
  const beside = (own: object, width: number, height: number) => sideMargins(readerSettings({ 'reader.side_margin_percent': '10' }, own), width, height)
  assert.deepEqual(beside({}, 390, 800), [52, 52])
  assert.deepEqual(beside({ margin: 0 }, 390, 800), [28, 28])
  assert.deepEqual(beside({ left: 0, right: 16 }, 390, 800), [0, 16])
  assert.deepEqual(beside({ left: 200, right: 16 }, 390, 800), [96, 16], 'a quarter of the page at most')
  assert.deepEqual(beside({ left: null, right: null }, 390, 800), [52, 52])
  assert.deepEqual([readerSettings({}, { left: '9' }).left, readerSettings({}, { left: 900 }).left], [null, 400])
})

test('the name of a font file says which face it is', () => {
  for (const [file, family, weight, italic] of [
    ['Bitter-Regular.ttf', 'Bitter', '400', false], ['Bitter-BoldItalic.ttf', 'Bitter', '700', true], ['Bitter Semi_Bold.otf', 'Bitter Semi', '700', false],
    ['Source_Serif-SemiBold.woff2', 'Source Serif', '600', false], ['Literata-Italic-VariableFont_opsz,wght.ttf', 'Literata', '100 900', true],
    ['Bitter[wght].ttf', 'Bitter', '100 900', false], ['OpenDyslexic.woff', 'OpenDyslexic', '400', false], ['Bold.ttf', 'Bold', '400', false],
  ] as const) assert.deepEqual(faceOf(file), { family, weight, italic }, file)
})

test('keys with a modifier stay with the browser', () => {
  const press = (key: string, more = {}) => actionOf({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...more } as KeyboardEvent)
  assert.equal(press('ArrowLeft'), 'left')
  assert.equal(press(' '), 'next')
  assert.equal(press(' ', { shiftKey: true }), 'previous')
  assert.equal(press('f'), 'fullScreen')
  assert.equal(press('f', { ctrlKey: true }), 'search')
  assert.equal(press('ArrowLeft', { altKey: true }), null)
  assert.equal(press('t', { ctrlKey: true }), null)
  assert.ok(isLetterKey({ key: 't', ctrlKey: false, metaKey: false, altKey: false } as KeyboardEvent))
})
