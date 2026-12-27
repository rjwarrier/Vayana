import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import { test } from 'node:test'

const bridge = await readFile(new URL('../src/main/assets/bridge.js', import.meta.url), 'utf8')
const slice = (from, to) => bridge.slice(bridge.indexOf(from), bridge.indexOf(to))
const source = slice('function isTextAnnotationValue(', 'async function goToHref(') +
    slice('let activeAnnotationsList = []', 'function matchTextAnnotationsForDoc(')

function fixture() {
    const drawn = []
    const matched = []
    const logs = []
    const context = vm.createContext({
        fixedLayout: false,
        annotationRevision: 0,
        popularBadgeIndexDirty: false,
        pendingQuoteAdds: new Set(),
        resolvedTextAnnotations: new Map(),
        resolvedTextFingerprints: new Map(),
        authoritativeSourceForCfi: new Map(),
        renderedAnnotations: new Set(),
        standardAnnotationFingerprints: new Map(),
        resetPopularBadgeResolutionRetries() {},
        scheduleBadgeLayout() {},
        matchTextAnnotationsForDoc: (doc, index) => matched.push(index),
        post: (type, payload) => logs.push([type, payload]),
        view: {
            renderer: { getContents: () => [{ index: 1, doc: {} }] },
            // As foliate's view.js does it: a value it cannot resolve gives null.
            addAnnotation: async ({ value }) => {
                const { index } = await (value.startsWith('epubcfi(/6/4!') ? { index: 1 } : null)
                drawn.push(value)
                return { index, drawn: true }
            },
            deleteAnnotation: async ({ value }) => { drawn.splice(drawn.indexOf(value), 1) },
        },
    })
    vm.runInContext(source, context)
    return {
        context, drawn, matched, logs,
        render: async annotations => {
            context.renderAnnotations(annotations)
            await new Promise(resolve => setImmediate(resolve))
        },
    }
}

const first = { id: '1', value: 'epubcfi(/6/4!/4/2,/1:0,/1:5)', type: 'highlight', editable: true }
const last = { id: '2', value: 'epubcfi(/6/4!/4/4,/1:0,/1:5)', type: 'highlight', editable: true }

for (const value of ['x', 'epubcfi(/6/98!/4/2,/1:0,/1:5)', 'goodreads:1']) {
    test(`only the annotation with no place in the file is left out: ${value}`, async () => {
        const f = fixture()
        await f.render([first, { id: '3', value, type: 'highlight', editable: true }, last])
        assert.deepEqual(f.drawn, [first.value, last.value])
        assert.deepEqual([...f.context.renderedAnnotations], [first.value, last.value])
        assert.deepEqual(f.matched, [1], 'popular quotes are still looked for by their text')
        assert.equal(f.logs.length, 1)

        await f.render([last])
        assert.deepEqual(f.drawn, [last.value], 'later changes still apply')
    })
}

test('popular quotes are placed by their text and never drawn at their value', async () => {
    const f = fixture()
    await f.render([{ id: '4', value: 'goodreads-quote:1', type: 'underline', popular: true, text: 'A made-up quote' }, first])
    assert.deepEqual(f.drawn, [first.value])
    assert.deepEqual(f.matched, [1])
    assert.deepEqual(f.logs, [])
})
