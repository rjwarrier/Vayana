import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'

const cfiSource = await readFile(new URL('../src/main/assets/foliate/epubcfi.js', import.meta.url), 'utf8')
const CFI = await import(`data:text/javascript;base64,${Buffer.from(cfiSource).toString('base64')}`)
const bridge = await readFile(new URL('../src/main/assets/bridge.js', import.meta.url), 'utf8')
const source = bridge.slice(bridge.indexOf('function selectedTextOf('), bridge.indexOf('function clearSelection('))

// The second section of a made-up book is on screen.
function fixture() {
    const { window } = new JSDOM('<body><p>one two three four five six</p><p>seven eight</p></body>')
    globalThis.NodeFilter = window.NodeFilter
    const doc = window.document
    const posts = []
    const view = {
        renderer: { getContents: () => [{ index: 1, doc }] },
        resolveCFI: cfi => {
            const parts = CFI.parse(cfi)
            const index = CFI.fake.toIndex((parts.parent ?? parts).shift())
            return { index, anchor: doc => CFI.toRange(doc, parts) }
        },
        getCFI: (index, range) => CFI.joinIndir(CFI.fake.fromIndex(index), CFI.fromRange(range)),
    }
    const context = vm.createContext({ view, Range: window.Range, post: (type, payload) => posts.push([type, payload]) })
    vm.runInContext(source, context)
    const [first, second] = [...doc.querySelectorAll('p')].map(p => p.firstChild)
    const cfiOf = (startNode, start, endNode, end, section = 1) => {
        const range = doc.createRange()
        range.setStart(startNode, start)
        range.setEnd(endNode, end)
        return view.getCFI(section, range)
    }
    return {
        window, doc, first, second, cfiOf,
        cfi: (text, section) => {
            const start = first.data.indexOf(text)
            return cfiOf(first, start, first, start + text.length, section)
        },
        merge: (cfi, others) => {
            context.mergeRanges(7, cfi, others)
            const [type, reply] = posts.filter(([type]) => type === 'reply').at(-1)
            assert.equal(type, 'reply')
            assert.equal(reply.requestId, 7)
            return { ...reply, merged: reply.merged && [...reply.merged].sort() }
        },
    }
}

for (const [name, selected, other, joined] of [
    ['one that starts before it', 'three four', 'two three', 'two three four'],
    ['one that ends after it', 'two three', 'three four', 'two three four'],
    ['one inside it', 'two three four', 'three', 'two three four'],
    ['one around it', 'three', 'two three four', 'two three four'],
    ['one that touches its start', 'three four', 'two ', 'two three four'],
    ['one that touches its end', 'two three', ' four', 'two three four'],
]) {
    test(`a passage joins ${name}`, () => {
        const f = fixture()
        const reply = f.merge(f.cfi(selected), [f.cfi(other)])
        assert.equal(reply.text, joined)
        assert.equal(reply.cfi, f.cfi(joined))
        assert.deepEqual(reply.merged, [f.cfi(other)])
    })
}

test('a passage joins one it reaches only through another, in whatever order they come', () => {
    const f = fixture()
    const others = [f.cfi('three four'), f.cfi('four five')]
    for (const order of [others, others.toReversed()]) {
        const reply = f.merge(f.cfi('two three'), order)
        assert.equal(reply.text, 'two three four five')
        assert.equal(reply.cfi, f.cfi('two three four five'))
        assert.deepEqual(reply.merged, others.toSorted())
    }
})

test('separate passages and other sections stay apart', () => {
    const f = fixture()
    const apart = [f.cfi('one'), f.cfi('five six'), f.cfiOf(f.second, 0, f.second, 5), f.cfi('three', 0)]
    const nothing = f.merge(f.cfi('three'), apart)
    assert.equal(nothing.merged, undefined)
    assert.equal(nothing.cfi, undefined)
    assert.deepEqual(f.merge(f.cfi('three'), [...apart, f.cfi('three four')]).merged, [f.cfi('three four')])
})

test('a passage with no place in this file does not keep the others from joining', () => {
    const f = fixture()
    const reply = f.merge(f.cfi('two three'), ['epubcfi(/6/4!/4/90/1:3)', f.cfi('three four')])
    assert.equal(reply.text, 'two three four')
    assert.deepEqual(reply.merged, [f.cfi('three four')])
})

test('joined text is read like selected text, which keeps paragraphs apart, and the selection stays', () => {
    const f = fixture()
    // jsdom has no layout, so stand in for the line breaks a browser puts between the paragraphs of a selection.
    f.window.Selection.prototype.toString = function () {
        const { startOffset, endOffset } = this.getRangeAt(0)
        return `${f.first.data.slice(startOffset)}\n\n${f.second.data.slice(0, endOffset)}`
    }
    const selection = f.doc.getSelection()
    // Dragged backwards.
    selection.setBaseAndExtent(f.second, 5, f.first, 19)
    const reply = f.merge(f.cfiOf(f.first, 19, f.second, 5), [f.cfi('four five')])
    assert.equal(reply.text, 'four five six\n\nseven')
    assert.deepEqual([selection.anchorNode, selection.anchorOffset, selection.focusNode, selection.focusOffset],
        [f.second, 5, f.first, 19])
})
