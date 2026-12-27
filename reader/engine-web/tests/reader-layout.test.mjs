import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import { test } from 'node:test'

const bridge = await readFile(new URL('../src/main/assets/bridge.js', import.meta.url), 'utf8')
const source = bridge.slice(bridge.indexOf('function applyReaderMargin('), bridge.indexOf('function applyStyle('))

test('margin changes render once and height-only keyboard resizes do not repeat the margin render', () => {
    let attribute = null, renders = 0
    const renderer = {
        getAttribute: () => attribute,
        setAttribute: (_, value) => { attribute = value; renders++ },
        render: () => { renders++ },
    }
    const context = vm.createContext({ view: { renderer }, readerSideMarginPercent: 10, readerSideMarginsPx: null,
        window: {}, innerWidth: 500, innerHeight: 1000 })
    vm.runInContext(source, context)
    context.applyReaderMargin(10)
    assert.equal(attribute, '400px')
    assert.equal(renders, 1, 'paginator attribute callback already renders')
    context.innerHeight = 600
    context.applyReaderMargin(10)
    assert.equal(renders, 1, 'ResizeObserver handles the height change')
    context.applyReaderMargin(20)
    assert.equal(attribute, '300px')
    assert.equal(renders, 2)
    context.innerWidth = 1000
    context.innerHeight = 700
    context.applyReaderMargin(10)
    assert.equal(attribute, '360px')
    assert.equal(renders, 3)
    // With exact margins it only says whether there is room for two columns.
    context.readerSideMarginsPx = '16 16'
    context.applyReaderMargin(10)
    assert.equal(attribute, '450px')
    context.innerWidth = 500
    context.applyReaderMargin(10)
    assert.equal(attribute, '500px')
})

test('unchanged typography preserves pagination and margin-only changes do not rewrite CSS', () => {
    const operations = { styles: 0, resets: 0, counts: 0 }
    const renderer = { setStyles: () => { operations.styles++ } }
    const context = vm.createContext({ view: { renderer }, readerSideMarginPercent: 10, readerSideMarginsPx: null,
        DEFAULT_BLOCK_MARGIN: 48, readerTopMarginPx: 48, readerBottomMarginPx: 48,
        resetPageEstimate: () => { operations.resets++ },
        schedulePageCount: () => { operations.counts++ },
        applyReaderMargin: margin => { context.readerSideMarginPercent = margin },
    })
    const styleStart = bridge.indexOf('const appliedReaderStyles')
    vm.runInContext(bridge.slice(styleStart >= 0 ? styleStart : bridge.indexOf('function applyStyle('),
        bridge.indexOf('const BionicWordClass')), context)
    for (let i = 0; i < 100; i++) context.applyStyle('body{font-size:100%}', 10)
    assert.deepEqual(operations, { styles: 1, resets: 1, counts: 1 })
    context.applyStyle('body{font-size:100%}', 20)
    assert.deepEqual(operations, { styles: 1, resets: 2, counts: 2 })
    context.applyStyle('body{font-size:120%}', 20)
    assert.deepEqual(operations, { styles: 2, resets: 3, counts: 3 })
    context.view = { renderer: { setStyles: renderer.setStyles } }
    context.applyStyle('body{font-size:120%}', 20)
    assert.deepEqual(operations, { styles: 3, resets: 4, counts: 4 }, 'a replacement renderer needs its own style')

    // Top and bottom margins: set on the paginator, and a change lays the page out (and counts) again once.
    const attributes = {}
    context.view = { renderer: { setStyles: renderer.setStyles,
        getAttribute: name => attributes[name] ?? null, setAttribute: (name, value) => { attributes[name] = value },
        removeAttribute: name => { delete attributes[name] } } }
    context.applyStyle('body{font-size:120%}', 20, 48, 48)
    assert.deepEqual(attributes, { 'margin-top': '48px', 'margin-bottom': '48px' })
    assert.deepEqual(operations, { styles: 4, resets: 5, counts: 5 })
    context.applyStyle('body{font-size:120%}', 20, 64, 32)
    assert.deepEqual(attributes, { 'margin-top': '64px', 'margin-bottom': '32px' })
    assert.deepEqual(operations, { styles: 4, resets: 6, counts: 6 }, 'a margin change did not relayout')
    context.applyStyle('body{font-size:120%}', 20, 64, 32)
    assert.deepEqual(operations, { styles: 4, resets: 6, counts: 6 }, 'unchanged margins laid out again')
    context.applyStyle('body{font-size:120%}', 20, 999, -5)
    assert.deepEqual(attributes, { 'margin-top': '200px', 'margin-bottom': '0px' }, 'margins not clamped')
    context.applyStyle('body{font-size:120%}', 20)
    assert.deepEqual(attributes, { 'margin-top': '200px', 'margin-bottom': '0px' }, 'an older caller reset the margins')

    // Exact left and right margins, only for a caller that gives them.
    const { counts } = operations
    context.applyStyle('body{font-size:120%}', 20, 48, 48, [4, 24])
    context.applyStyle('body{font-size:120%}', 20, 48, 48, [4, 24])
    assert.equal(attributes['side-margins'], '4 24')
    assert.equal(operations.counts, counts + 1, 'exact margins lay out again once')
    context.applyStyle('body{font-size:120%}', 20, 48, 48)
    assert.equal('side-margins' in attributes, false)
    assert.equal(operations.counts, counts + 2)
})

test('saved page counts are keyed on the margins the page is laid out with, capped at a quarter of the height', () => {
    const context = vm.createContext({ DEFAULT_BLOCK_MARGIN: 48, readerTopMarginPx: 160, readerBottomMarginPx: 40 })
    const styleStart = bridge.indexOf('const appliedReaderStyles')
    vm.runInContext(bridge.slice(styleStart, bridge.indexOf('const BionicWordClass')), context)
    assert.deepEqual([...context.usedBlockMargins(800)], [160, 40])
    assert.deepEqual([...context.usedBlockMargins(360)], [90, 40], 'a short landscape screen caps the top margin')
    assert.deepEqual([...context.usedBlockMargins(0)], [160, 40], 'an unknown height applies no cap')
})
