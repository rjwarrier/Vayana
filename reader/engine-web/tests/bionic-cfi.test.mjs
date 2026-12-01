import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'

const cfiSource = await readFile(new URL('../src/main/assets/foliate/epubcfi.js', import.meta.url), 'utf8')
const CFI = await import(`data:text/javascript;base64,${Buffer.from(cfiSource).toString('base64')}`)
const bridge = await readFile(new URL('../src/main/assets/bridge.js', import.meta.url), 'utf8')
// Exercise the actual formatting code without initializing the Android reader bridge.
const formatting = bridge.slice(bridge.indexOf('const BionicWordClass'), bridge.indexOf('function wireSelection'))

function fixture(contentType = 'text/html', body = '<p>Hello beautiful world <em>reader</em> again.</p>') {
    const { window } = new JSDOM(`<html xmlns="http://www.w3.org/1999/xhtml"><head></head><body>${body}</body></html>`, { contentType })
    globalThis.NodeFilter = window.NodeFilter
    const context = vm.createContext({
        NodeFilter: window.NodeFilter,
        documentTextIndexes: new WeakMap(),
        unmatchedInDoc: new WeakMap(),
        completedMatchingRevision: new WeakMap(),
    })
    vm.runInContext(formatting, context)
    return {
        doc: window.document,
        context,
        format: context.transformBionicWords,
        revert: context.revertBionicWords,
    }
}

test('XHTML EPUB chapters get HTML bold elements and retain their text and saved locations', () => {
    const { doc, format, revert } = fixture('application/xhtml+xml')
    doc.querySelector('p').append(doc.createTextNode(' <words> & "quotes" café.'))
    const originalText = doc.body.textContent
    const range = doc.createRange()
    range.setStart(doc.querySelector('p').firstChild, 6)
    range.setEnd(doc.querySelector('em').firstChild, 4)
    const selectedText = range.toString()
    const cfi = CFI.fromRange(range)

    format(doc)
    const wrapper = doc.querySelector('.vayana-bionic-word')
    const bold = wrapper.querySelector('b')
    assert.equal(wrapper.namespaceURI, 'http://www.w3.org/1999/xhtml')
    assert.equal(bold.namespaceURI, 'http://www.w3.org/1999/xhtml')
    assert.equal(bold.textContent, 'Hel')
    assert.equal(doc.body.textContent, originalText)
    assert.equal(CFI.toRange(doc, CFI.parse(cfi)).toString(), selectedText)
    const formattedCfi = CFI.fromRange(CFI.toRange(doc, CFI.parse(cfi)))
    assert.equal(formattedCfi, cfi)

    revert(doc)
    assert.equal(doc.querySelectorAll('.vayana-bionic-word,b').length, 0)
    assert.equal(doc.body.textContent, originalText)
    assert.equal(CFI.toRange(doc, CFI.parse(cfi)).toString(), selectedText)
})

for (const contentType of ['text/html', 'application/xhtml+xml']) {
    test(`${contentType}: Unicode fixation points never split a character or combining sequence`, () => {
        for (const word of ['𐐀', '𐐀𐐨𐐻', 'e\u0301lan', 'മലയാളം', 'किताब', 'ക്ഷേത്രം', 'a\u0301b\u0327c']) {
            const { doc, format, revert } = fixture(contentType, `<p>${word}</p>`)
            const range = doc.createRange()
            range.setStart(doc.querySelector('p').firstChild, 0)
            range.setEnd(doc.querySelector('p').firstChild, word.length)
            const cfi = CFI.fromRange(range)
            assert.doesNotThrow(() => format(doc), word)
            const bold = [...doc.querySelectorAll('b')]
            assert.equal(bold.length, 1, `${word}: one fixation point per word`)
            const graphemes = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(word)]
            const expected = graphemes.slice(0, Math.ceil(graphemes.length / 2)).map(part => part.segment).join('')
            assert.equal(bold[0].textContent, expected, word)
            assert.equal(doc.querySelector('p').textContent, word)
            assert.equal(CFI.toRange(doc, CFI.parse(cfi)).toString(), word)
            assert.equal(CFI.fromRange(CFI.toRange(doc, CFI.parse(cfi))), cfi)
            revert(doc)
            assert.equal(doc.querySelector('p').textContent, word)
            assert.equal(CFI.toRange(doc, CFI.parse(cfi)).toString(), word)
        }
    })

    test(`${contentType}: diagrams, formulas and text controls keep their original DOM`, () => {
        const { doc, format, revert } = fixture(contentType,
            '<p>Readable prose</p><svg xmlns="http://www.w3.org/2000/svg"><text>Diagram</text></svg>' +
            '<math xmlns="http://www.w3.org/1998/Math/MathML"><mi>variable</mi></math>' +
            '<textarea>Editable words</textarea><select><option>First option</option></select>' +
            '<script>const example = "words";</script><style>p { color: red; }</style>')
        const untouched = [...doc.querySelectorAll('svg,math,textarea,select,script,style')]
            .map(element => [element, element.innerHTML, element.firstChild])
        format(doc)
        assert.ok(doc.querySelector('p b'))
        for (const [element, markup, child] of untouched) {
            assert.equal(element.innerHTML, markup, element.tagName)
            assert.equal(element.firstChild, child, element.tagName)
        }
        revert(doc)
        for (const [element, markup] of untouched) assert.equal(element.innerHTML, markup)
    })

    test(`${contentType}: repeated toggles preserve publisher markup, links and saved highlights`, () => {
        const { doc, context } = fixture(contentType,
            '<p id="chapter">Read <strong>bold text</strong> and <a href="#chapter">linked words</a> &amp; &lt;symbols&gt;.</p>')
        const original = doc.body.innerHTML
        const link = doc.querySelector('a')
        const range = doc.createRange()
        range.setStart(doc.querySelector('strong').firstChild, 2)
        range.setEnd(link.firstChild, 7)
        const text = range.toString()
        const cfi = CFI.fromRange(range)
        for (let toggle = 0; toggle < 12; toggle++) {
            vm.runInContext(`bionicReadingEnabled = ${toggle % 2 === 0}`, context)
            context.applyBionicReadingToDoc(doc)
            assert.equal(CFI.toRange(doc, CFI.parse(cfi)).toString(), text)
            assert.equal(doc.querySelector('a'), link)
            if (toggle % 2) assert.equal(doc.body.innerHTML, original)
        }
    })
}

test('enabling before a book opens also formats later chapters and invalidates pagination only on changes', () => {
    const { doc, context } = fixture('application/xhtml+xml')
    let resets = 0, counts = 0
    context.view = null
    context.resetPageEstimate = () => resets++
    context.schedulePageCount = () => counts++
    context.setBionicReading(true)
    context.view = { renderer: { getContents: () => [{ doc }] } }
    context.setBionicReading(true)
    assert.ok(doc.querySelector('b'))
    const { doc: nextChapter } = fixture('application/xhtml+xml')
    context.applyBionicReadingToDoc(nextChapter)
    assert.ok(nextChapter.querySelector('b'))
    context.view.renderer.getContents = () => [{ doc }, { doc: nextChapter }]
    context.setBionicReading(false)
    assert.equal(doc.querySelector('b'), null)
    assert.equal(nextChapter.querySelector('b'), null)
    assert.equal(resets, 1)
    assert.equal(counts, 1)
    context.setBionicReading(false)
    assert.equal(resets, 1)
})

test('a partial formatting failure can be retried and never retains stale text indexes', () => {
    const { doc, context } = fixture('application/xhtml+xml')
    vm.runInContext('bionicReadingEnabled = true', context)
    const createElement = doc.createElement.bind(doc)
    let created = 0
    doc.createElement = (...args) => {
        if (++created === 2) throw new Error('interrupted formatting')
        return createElement(...args)
    }
    context.documentTextIndexes.set(doc, {})
    context.unmatchedInDoc.set(doc, new Set())
    context.completedMatchingRevision.set(doc, 1)
    assert.throws(() => context.applyBionicReadingToDoc(doc), /interrupted formatting/)
    assert.equal(context.documentTextIndexes.has(doc), false)
    assert.equal(context.unmatchedInDoc.has(doc), false)
    assert.equal(context.completedMatchingRevision.has(doc), false)
    assert.equal(doc.querySelector('.vayana-bionic-word'), null, 'the partial pass is rolled back')
    doc.createElement = createElement
    context.applyBionicReadingToDoc(doc)
    assert.ok(doc.querySelector('em b'), 'the unprocessed part of the chapter is retried')
    assert.equal(doc.querySelectorAll('.vayana-bionic-word .vayana-bionic-word').length, 0)
})

test('an original highlight resolves to the same text after enabling and disabling bionic reading', () => {
    const { doc, format, revert } = fixture()
    const range = doc.createRange()
    range.setStart(doc.querySelector('p').firstChild, 6)
    range.setEnd(doc.querySelector('em').firstChild, 4)
    const text = range.toString()
    const cfi = CFI.fromRange(range)
    format(doc)
    const formatted = CFI.toRange(doc, CFI.parse(cfi))
    assert.equal(formatted.toString(), text)
    assert.equal(CFI.fromRange(formatted), cfi)
    revert(doc)
    assert.equal(CFI.toRange(doc, CFI.parse(cfi)).toString(), text)
})

test('a highlight created inside bold text survives reopening the unformatted book', () => {
    const { doc, format } = fixture()
    format(doc)
    const bold = doc.querySelectorAll('b')[1].firstChild
    const range = doc.createRange()
    range.setStart(bold, 1)
    range.setEnd(bold, 4)
    const cfi = CFI.fromRange(range)
    const { doc: reopened } = fixture()
    assert.equal(CFI.toRange(reopened, CFI.parse(cfi)).toString(), range.toString())
})

test('a collapsed reading position keeps its original offset across formatting', () => {
    const { doc, format, revert } = fixture()
    const range = doc.createRange()
    range.setStart(doc.querySelector('p').firstChild, 9)
    range.collapse(true)
    const cfi = CFI.fromRange(range)
    format(doc)
    assert.equal(CFI.fromRange(CFI.toRange(doc, CFI.parse(cfi))), cfi)
    revert(doc)
    const restored = CFI.toRange(doc, CFI.parse(cfi))
    assert.equal(restored.startOffset, 9)
    assert.equal(restored.startContainer, doc.querySelector('p').firstChild)
})

test('applying bionic reading on every page turn leaves a document already in the wanted state alone', () => {
    const { doc, context } = fixture()
    const index = { cached: true }
    const missing = new Set(['quote'])
    const cachesSurvive = () => {
        context.documentTextIndexes.set(doc, index)
        context.unmatchedInDoc.set(doc, missing)
        context.applyBionicReadingToDoc(doc)
        return context.documentTextIndexes.get(doc) === index && context.unmatchedInDoc.get(doc) === missing
    }

    assert.ok(cachesSurvive(), 'bionic off, nothing to revert')

    vm.runInContext('bionicReadingEnabled = true', context)
    assert.ok(!cachesSurvive(), 'turning it on restructures the text, so the caches must go')
    const markup = doc.body.innerHTML
    assert.ok(cachesSurvive(), 'already formatted')
    assert.equal(doc.body.innerHTML, markup)

    vm.runInContext('bionicReadingEnabled = false', context)
    assert.ok(!cachesSurvive(), 'turning it off restructures the text again')
    assert.equal(doc.querySelectorAll('b').length, 0)
    assert.ok(cachesSurvive(), 'already reverted')
})
