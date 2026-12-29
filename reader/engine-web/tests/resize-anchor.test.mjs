import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'

const source = await readFile(new URL('../src/main/assets/foliate/paginator.js', import.meta.url), 'utf8')
test('a paragraph ending exactly at a column boundary is not the next page resize anchor', () => {
    const { window } = new JSDOM('<body><p>previous</p><p>current</p></body>')
    const doc = window.document
    const paragraphs = [...doc.querySelectorAll('p')]
    const box = (left, right) => new window.DOMRect(left, 0, right - left, 20)
    window.Element.prototype.getBoundingClientRect = function () {
        return this === paragraphs[0] ? box(0, 100) : box(100, 200)
    }
    window.Range.prototype.getClientRects = function () {
        const node = this.startContainer
        const base = node.parentNode === paragraphs[0] ? 0 : 100
        const length = node.textContent.length || 1
        return [box(base + this.startOffset / length * 100, base + this.endOffset / length * 100)]
    }
    window.Range.prototype.getBoundingClientRect = function () { return this.getClientRects()[0] }
    const context = vm.createContext({ NodeFilter: window.NodeFilter, DOMRect: window.DOMRect, doc })
    const start = source.indexOf('const makeRange =')
    const end = source.indexOf('const selectionIsBackward =')
    vm.runInContext(source.slice(start, end) + '\nglobalThis.visible = getVisibleRange(doc, 100, 200, x => x)', context)
    assert.ok(context.visible.startContainer === paragraphs[1] || context.visible.startContainer === paragraphs[1].firstChild)
    assert.equal(context.visible.startOffset, 0)
})
