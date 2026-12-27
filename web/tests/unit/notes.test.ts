import assert from 'node:assert/strict'
import test from 'node:test'
import { toBook, type Note } from '../../src/library/books.ts'
import { deleteNote, editNote, joinable, makeNote, markPassage, toMarkdown, undelete } from '../../src/library/notes.ts'
import { applyChanges, Draft, type Change } from '../../src/sync/draft.ts'
import { SliceKinds, type JsonRecord, type Manifest } from '../../src/sync/snapshot.ts'
import { kindle, withoutNulls } from '../kindle.ts'

const Now = 10_000_000
const note = (changes: Partial<Note> = {}): Note => ({
  id: 'a', bookId: 'b', type: 'HIGHLIGHT', color: 'yellow', locator: 'epubcfi(/6/4!/4/2,/1:0,/1:9)', chapter: 'One', chapterHref: '',
  text: 'Some text', note: '', question: '', createdAt: 1000, updatedAt: 1000, popular: false, ...changes,
})
const manifest = { document: {}, paths: new Map() } as unknown as Manifest
/** Both lists after [changes], read as the library would. */
function apply(annotations: JsonRecord[], tombstones: JsonRecord[], changes: Change[]) {
  const draft = new Draft(manifest, new Map<string, JsonRecord>([
    ['books', { books: [{ syncId: 'b' }] }], ['annotations', { annotations }], ['tombstones', { tombstones }],
  ]), Now)
  applyChanges(draft, changes)
  return { annotations: draft.list('annotations'), tombstones: draft.list('tombstones'), touched: draft.touched }
}

test('every mix of versions gives what the Kindle makes of it', () => {
  assert.equal(SliceKinds.get('annotations')!.array, 'annotations')
  const call = kindle({ H: 'highlights.lua' })
  const stamps = [undefined, 2000, 3000, 4000]
  let cases = 0
  for (const old of stamps) for (const oldDeleted of old ? [false, true] : [false]) for (const grave of stamps) for (const deleted of [false, true]) {
    const annotations: JsonRecord[] = old ? [{
      syncId: 'a', bookSyncId: 'b', type: 'HIGHLIGHT', colorKey: 'blue', locator: 'old', chapterHref: 'x.html', readerNote: 'Old note',
      reviewQuestion: 'Why?', createdAt: 1000, updatedAt: old, isDeleted: oldDeleted, future: 'kept',
    }] : []
    const tombstones: JsonRecord[] = [{ syncId: 'z', entityType: 'book', deletedAt: 5 },
      ...grave ? [{ syncId: 'a', entityType: 'annotation', deletedAt: grave }] : []]
    const { record, at } = deleted ? deleteNote(note({ updatedAt: 1 }), 3000) : editNote(note({ updatedAt: 1 }), { color: 'pink' }, 3000)
    const { reviewQuestion: _, ...sent } = record // the Kindle has no such thing
    const ours = apply(annotations, tombstones, [{ kind: 'annotation', at, record: sent }])
    const theirs = call('H.publish', { annotations }, { tombstones }, [{ key: 'k', record: sent }], { b: true }, Now, {}) as
      { annotations?: { annotations: JsonRecord[] }; tombstones?: { tombstones: JsonRecord[] } }
    const name = JSON.stringify({ old, oldDeleted, grave, deleted })
    assert.deepEqual(withoutNulls(ours.annotations), withoutNulls(theirs.annotations?.annotations ?? annotations), name)
    assert.deepEqual(ours.tombstones, theirs.tombstones?.tombstones ?? tombstones, name)
    assert.deepEqual([ours.touched.has('annotations'), ours.touched.has('tombstones')], [Boolean(theirs.annotations), Boolean(theirs.tombstones)], name)
    cases++
  }
  assert.equal(cases, 56)
})

test('a deletion can be taken back while it is held', () => {
  const { record } = makeNote(note({ note: 'Mine', question: 'Why?' }), 2000)
  const made = note({ id: String(record.syncId), note: 'Mine', question: 'Why?', createdAt: 2000, updatedAt: 2000 })
  const deletion = deleteNote(made, 2000)
  assert.ok(deletion.at > 2000 && deletion.hold! > 2000)
  assert.deepEqual(apply([record], [], [deletion]).annotations.map(({ isDeleted }) => isDeleted), [true])
  const back = apply([record], [], [undelete(made, deletion)])
  assert.deepEqual(back.annotations, [{ ...record, updatedAt: deletion.at + 1 }])
  assert.deepEqual(back.tombstones, [])
})

test('clearing a note takes it out of the record', () => {
  const { record } = makeNote(note({ note: 'Mine', question: 'Why?' }), 2000)
  const [cleared] = apply([record], [], [editNote(note({ id: String(record.syncId), updatedAt: 2000 }), { note: ' ', question: '' }, 3000)]).annotations
  assert.equal('readerNote' in cleared! || 'reviewQuestion' in cleared!, false)
})

test('a new mark joins those it overlaps, as on Android', () => {
  const [first, second] = [
    note({ id: '1', locator: 'epubcfi(/6/4!/4/2,/1:0,/1:5)', note: 'One', createdAt: 5, chapter: 'Kept' }),
    note({ id: '2', locator: 'epubcfi(/6/4!/4/2,/1:20,/1:25)', note: 'Two', createdAt: 9 }),
  ]
  const others = [note({ id: '3', type: 'UNDERLINE' }), note({ id: '4', locator: 'epubcfi(/6/8!/4/2,/1:0,/1:5)' }), note({ id: '5', popular: true })]
  const passage = note({ id: '', color: 'green', locator: 'epubcfi(/6/4!/4/2,/1:3,/1:22)', note: '', chapter: 'New' })
  const notes = [second, first, ...others]
  assert.deepEqual(joinable(notes, 'HIGHLIGHT', passage.locator).map(({ id }) => id), ['2', '1'])
  const union = { cfi: 'epubcfi(union)', text: 'All of it', merged: [first.locator, second.locator] }
  const changes = markPassage(notes, passage, union, Now) as Extract<Change, { kind: 'annotation' }>[]
  assert.deepEqual(changes.map(({ record, hold }) => [record.syncId, record.isDeleted, hold]), [['1', false, undefined], ['2', true, undefined]])
  const { locator, selectedText, colorKey, readerNote, chapterTitle } = changes[0]!.record
  assert.deepEqual([locator, selectedText, colorKey, readerNote, chapterTitle], ['epubcfi(union)', 'All of it', 'green', 'Two\n\nOne', 'Kept'])

  // The same passage again changes its mark. A note never joins anything.
  const again = markPassage(notes, { ...passage, locator: first.locator }, null, Now) as typeof changes
  assert.deepEqual(again.map(({ record }) => [record.syncId, record.colorKey, record.readerNote]), [['1', 'green', 'One']])
  assert.match(String((markPassage(notes, { ...passage, type: 'NOTE', locator: first.locator }, null, Now) as typeof changes)[0]!.record.syncId), /^annotation-/)
})

test('Markdown is what Android exports', () => {
  const book = toBook({ syncId: 'b 1', title: 'A "quiet"\nbook', author: 'Someone', tagsCsv: 'one, two' })
  assert.equal(toMarkdown(book, [
    note({ id: 'x', text: 'Line one\nLine two', note: 'See #Later and a#b', question: 'Why?' }),
    note({ id: 'y', type: 'BOOKMARK', text: '' }),
    note({ id: 'z', chapter: '', text: 'Loose' }),
  ]), `---
title: "A \\"quiet\\"\\nbook"
author: "Someone"
tags: ["one", "two", "later"]
---

# A "quiet" book
*Someone*

## One

**Why?**

> Line one
> Line two

[↗](vayana://passage?book=b%201&annotation=x)

See #Later and a#b

> Loose

[↗](vayana://passage?book=b%201&annotation=z)`)
})
