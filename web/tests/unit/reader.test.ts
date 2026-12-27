import assert from 'node:assert/strict'
import { test } from 'node:test'
import { actionOf, isLetterKey } from '../../src/reader/actions.ts'
import { bookCss, pageColors, readerSettings, Themes } from '../../src/reader/style.ts'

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
  const css = (own: object) => bookCss(readerSettings({}, own), pageColors('DARK', false), '/fonts/')
  assert.match(css({ fontSize: 140 }), /font-size:140%/)
  assert.match(css({ bookFonts: false }), /font-family:inherit/)
  assert.doesNotMatch(css({ bookFonts: true }), /font-family:inherit/)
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
