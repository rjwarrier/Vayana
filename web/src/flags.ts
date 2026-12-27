import type { ChangeKind } from './sync/draft.ts'

const Kinds: ChangeKind[] = ['position', 'session', 'status', 'annotation', 'readNext', 'rating', 'detail', 'deletion', 'shelf', 'shelfBook', 'book', 'cover', 'offline', 'word', 'lookup', 'log']
const wanted = String(import.meta.env.VITE_SEND ?? '').split(',')

/**
 * The kinds of changes this build sends to GitHub. None, unless VITE_SEND names them ("position,session", or "all"):
 * each is meant to be switched on after its check on real devices (PLAN.md). What is not sent stays in this browser.
 */
export const sends: ReadonlySet<ChangeKind> = new Set(Kinds.filter(kind => wanted.includes('all') || wanted.includes(kind)))
