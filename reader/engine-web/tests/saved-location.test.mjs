import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'

const cfiSource = await readFile(new URL('../src/main/assets/foliate/epubcfi.js', import.meta.url), 'utf8')
const CFI = await import(`data:text/javascript;base64,${Buffer.from(cfiSource).toString('base64')}`)
const bridge = await readFile(new URL('../src/main/assets/bridge.js', import.meta.url), 'utf8')
const source = bridge.slice(bridge.indexOf('async function goToSavedLocation('), bridge.indexOf('async function goToPage('))

// Spine item 11 (/6/22) holds a chapter shaped like the Kindle book the bug was seen in.
const chapter = '<div id="ch_5"><h2>Five</h2><p>First paragraph.</p><p>It was flooded with electric light.</p></div>'
function fixture({ fixed = false } = {}) {
    const { window } = new JSDOM(`<html xmlns="http://www.w3.org/1999/xhtml"><head></head><body id="text">${chapter}</body></html>`)
    globalThis.NodeFilter = window.NodeFilter
    const navigated = [], fractions = []
    const sections = Array.from({ length: 30 }, () => ({ createDocument: async () => window.document }))
    const view = {
        book: { sections },
        resolveNavigation(target) {
            // foliate's own fallback resolver (View.resolveCFI without book.resolveCFI)
            const parts = CFI.parse(target)
            const index = CFI.fake.toIndex((parts.parent ?? parts).shift())
            return { index, anchor: doc => CFI.toRange(doc, parts) }
        },
        goTo: async value => navigated.push(value),
    }
    const context = vm.createContext({ view, fixedLayout: fixed, Number, Math, String, post() {},
        goToFraction: value => fractions.push(value) })
    vm.runInContext(source, context)
    return { go: context.goToSavedLocation, navigated, fractions }
}

test('a KOReader position opens at its CFI, not its page-based fraction', async () => {
    const f = fixture()
    const kindle = 'epubcfi(/6/22!/4[text]/2[ch_5]/6/1:16)'
    await f.go(kindle, 0.2694)
    assert.deepEqual(f.navigated, [kindle])
    assert.deepEqual(f.fractions, [])
})

test('an Android range CFI opens at its CFI', async () => {
    const f = fixture()
    const android = 'epubcfi(/6/22!/4[text]/2[ch_5]/6,/1:16,/1:24)'
    await f.go(android, 0.31)
    assert.deepEqual(f.navigated, [android])
})

test('an offset past the source text opens at the start of that text', async () => {
    const f = fixture()
    await f.go('epubcfi(/6/22!/4[text]/2[ch_5]/6/1:900)', 0.27)
    assert.deepEqual(f.navigated, ['epubcfi(/6/22!/4[text]/2[ch_5]/6/1)'])
    assert.deepEqual(f.fractions, [])
})

test('a CFI the book cannot resolve falls back to the fraction', async () => {
    for (const cfi of ['epubcfi(/6/200!/4/2/1:0)', 'epubcfi(/6/22!/4/2/40/1:0)', 'not a cfi']) {
        const f = fixture()
        await f.go(cfi, 0.4)
        assert.deepEqual(f.navigated, [], cfi)
        assert.deepEqual(f.fractions, [0.4], cfi)
    }
})

test('fixed-layout pages open at their own page, else by fraction', async () => {
    const f = fixture({ fixed: true })
    await f.go('epubcfi(/6/24)', 0.5)
    assert.deepEqual(f.navigated, ['epubcfi(/6/24)'])
    assert.deepEqual(f.fractions, [])
    const g = fixture({ fixed: true })
    await g.go('epubcfi(/6/400)', 0.5)
    assert.deepEqual(g.navigated, [])
    assert.deepEqual(g.fractions, [0.5])
})
