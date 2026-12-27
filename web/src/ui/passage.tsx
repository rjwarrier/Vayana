/** A passage of a printed book, typed in. The app for Android can also take it from a photo. */
import type { Book } from '../library/books.ts'
import { makeNote } from '../library/notes.ts'
import { text } from '../text.ts'
import { useLibrary } from './books.tsx'
import { Field } from './parts.tsx'

const words = text.book.passage
const MostLetters = 16_384

export function AddPassage({ book, onDone }: { book: Book; onDone: () => void }) {
  const { change } = useLibrary()
  return (
    <form onSubmit={event => {
      event.preventDefault()
      const data = new FormData(event.currentTarget)
      const [passage, note, page] = ['passage', 'thought', 'page'].map(name => String(data.get(name) ?? '').trim())
      if (!passage) return
      change([makeNote({
        // The same kind of place that Android gives them.
        bookId: book.id, type: 'HIGHLIGHT', color: 'yellow', locator: `physical-page:${page || 0}:${crypto.randomUUID()}`, text: passage,
        chapter: page ? words.pageTitle.replace('%1$d', page) : '', chapterHref: '', note: note!, question: '',
      })])
      onDone()
    }}>
      <div class="field">
        <label for="passage">{words.passage}</label>
        <textarea id="passage" name="passage" rows={5} maxLength={MostLetters} required autofocus />
      </div>
      <Field name="page" type="number" min={1} max={100_000} label={words.page} />
      <div class="field">
        <label for="thought">{text.notebook.noteLabel}</label>
        <textarea id="thought" name="thought" rows={3} maxLength={MostLetters} />
      </div>
      <div class="actions"><button type="submit">{words.save}</button></div>
    </form>
  )
}
