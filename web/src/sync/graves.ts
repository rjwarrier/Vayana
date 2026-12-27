/**
 * What the deletion marks say about books and reading sessions. A phone's quick sync sends only the mark; the record
 * itself changes with the next full sync, which can be days later. The rules of mergeCloudBook, mergeCloudSession and
 * applyReadingStatsReset in Kotlin.
 */
import { progressStamp } from './overlay.ts'
import type { JsonRecord } from './snapshot.ts'

const time = (value: unknown) => typeof value === 'number' && value > 0 ? value : 0

/** When something was deleted, by the type and id of its mark. 0 when it was not. */
export type DeletedAt = (mark: string) => number

export const resetMark = (book: unknown) => `reading_progress_reset:reset:${book}`

/** [book] as it is with the marks counted in. Null when it was deleted for good. */
export function settleBook(book: JsonRecord, deletedAt: DeletedAt): JsonRecord | null {
  const id = book.syncId
  if (deletedAt(`book_purge:purge:${id}`)) return null
  let settled = book
  const deleted = deletedAt(`book:${id}`)
  if (deleted && book.isDeleted !== true && deleted >= time(book.deletionUpdatedAt)) {
    settled = { ...settled, isDeleted: true, deletionUpdatedAt: deleted, updatedAt: Math.max(time(book.updatedAt), deleted) }
  }
  const reset = deletedAt(resetMark(id))
  if (reset && Math.max(progressStamp(book), time(book.startedReadingAt), time(book.finishedReadingAt)) <= reset) {
    const { lastLocator: _, lastReadAt: _1, startedReadingAt: _2, finishedReadingAt: _3, ...rest } = settled
    settled = {
      ...rest, readingPercent: 0, totalReadingSeconds: 0,
      ...book.readingDisposition === 'READING' && { readingDisposition: 'ACTIVE' },
    }
  }
  return settled
}

export const isSessionGone = (session: JsonRecord, deletedAt: DeletedAt): boolean =>
  deletedAt(`reading_session:${session.syncId}`) > 0 || time(session.startedAt) <= deletedAt(resetMark(session.bookSyncId))
