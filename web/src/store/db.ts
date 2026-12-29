/**
 * Everything this browser keeps (DESIGN.md 5). All but the outbox, the user's own fonts and the dictionaries is a copy of what is on GitHub:
 * wiping it loses nothing. All but the fonts and the dictionaries belongs to one repository, and every write names the one it is for. A sync that was still running when the
 * user disconnected or changed repository is then refused, instead of bringing the old data back.
 */
import type { Bytes } from '../bytes.ts'
import type { FontFile } from '../fonts.ts'
import type { About, Pack } from '../library/pack.ts'
import { filesOf, keyOf, type Change } from '../sync/draft.ts'

const Version = 6 // 1: meta, documents, files. 2: covers. 3: outbox. 4: fonts. 5: dictionary, for one. 6: dictionaries
const OfRepository = ['meta', 'documents', 'files', 'covers', 'outbox'] as const
const Stores = [...OfRepository, 'fonts', 'dictionaries', 'dictionaryParts'] as const
type StoreName = typeof Stores[number]
/** Under which the dictionaries are listed, in the user's order. Their parts are under their name and first word. */
const DictionaryList = 'list'
const partsOf = (name: string) => IDBKeyRange.bound([name], [name, []])

/** The version of the library that is on this device. */
export interface SavedHead { commit: string; etag: string | null }
/** How this browser reaches the repository. The token is encrypted with the passphrase. */
export interface SavedConnection {
  owner: string
  repository: string
  branch: string
  deviceName: string
  token: Bytes
  /** Only while the user keeps this browser unlocked. Script can use this key but not read the passphrase from it. */
  key: CryptoKey | null
}
/** A change that is not known to be on GitHub. [id] is new each time the change is replaced by a later one. */
export interface Waiting { id: string; change: Change }
/** A change to one field of a book. */
export type Edit = Extract<Change, { kind: 'detail' }>
const MaxEdits = 500
/** The pages of each chapter of a book, as the engine counted them for one layout. */
export interface CountedLayout { layout: string; counts: unknown[] }
/** Counts of another build of the app or browser, by [stamp], are not used: either can lay a book out differently. */
interface CountedBook { book: string; stamp: string; layouts: CountedLayout[] }
const MostCountedBooks = 50
const MostLayouts = 4
export interface SavedLibrary extends SavedHead { manifest: string; documents: Map<string, string> }

const result = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
})

async function requireRepository(meta: IDBObjectStore, repository: string): Promise<void> {
  if (await result(meta.get('repository')) !== repository) {
    throw new Error('This browser is no longer connected to that repository')
  }
}

/** Removes changes from the outbox, unless a later one took their place meanwhile. */
async function forget(outbox: IDBObjectStore, gone: readonly Waiting[]): Promise<void> {
  for (const { id, change } of gone) {
    const now: Waiting | undefined = await result(outbox.get(keyOf(change)))
    if (now?.id === id) outbox.delete(keyOf(change))
  }
}

type Stored = (name: StoreName) => IDBObjectStore
/** The files that waiting changes are about. For some of them this is the only copy there is. */
const waitingFiles = async (store: Stored) =>
  new Set((await result<Waiting[]>(store('outbox').getAll())).flatMap(({ change }) => filesOf(change).map(({ id }) => id)))

async function removeOthers(store: Stored, files: ReadonlySet<string>, covers: ReadonlySet<string>): Promise<void> {
  const needed = await waitingFiles(store)
  for (const [name, wanted] of [['files', files], ['covers', covers]] as const) {
    for (const id of await result(store(name).getAllKeys())) if (!wanted.has(id as string) && !needed.has(id as string)) store(name).delete(id)
  }
}

export class Store {
  private readonly db: IDBDatabase

  private constructor(db: IDBDatabase) {
    this.db = db
    // Let a newer version of the app, opened in another tab, change the database.
    db.onversionchange = () => db.close()
  }

  static async open(): Promise<Store> {
    const request = indexedDB.open('vayana', Version)
    request.onupgradeneeded = () => {
      const db = request.result
      if (db.objectStoreNames.contains('dictionary')) db.deleteObjectStore('dictionary')
      for (const name of Stores) if (!db.objectStoreNames.contains(name)) db.createObjectStore(name)
    }
    return new Store(await result(request))
  }

  /** Makes [repository] the one this storage is for. What was kept for another is removed. */
  async useRepository(repository: string): Promise<void> {
    await this.run(OfRepository, 'readwrite', async store => {
      if (await result(store('meta').get('repository')) === repository) return
      for (const name of OfRepository) store(name).clear()
      store('meta').put(repository, 'repository')
    })
  }

  /** Which one that is. Null when nothing is kept yet. */
  repository(): Promise<string | null> {
    return this.run(['meta'], 'readonly', async store => await result(store('meta').get('repository')) ?? null)
  }

  /**
   * Makes this the storage of [repository], with its library, all in one step. With [moved] the library that was only here
   * goes with it: its books stay, and its content waits as changes. False, and nothing done, if it changed since it was [seen].
   */
  async connect(
    repository: string, connection: SavedConnection, saved: SavedLibrary, moved: { seen: SavedHead | null; waiting: readonly Waiting[]; changes: readonly Change[] } | null,
  ): Promise<boolean> {
    return this.run(OfRepository, 'readwrite', async store => {
      if (moved) {
        const [head, waiting]: [SavedHead | undefined, Waiting[]] = await Promise.all([result(store('meta').get('library')), result(store('outbox').getAll())])
        const ids = (all: readonly Waiting[]) => all.map(({ id }) => id).join()
        if (head?.commit !== moved.seen?.commit || ids(waiting) !== ids(moved.waiting)) return false
      }
      for (const name of moved ? ['meta', 'documents', 'outbox'] as const : OfRepository) store(name).clear()
      const { documents, ...head } = saved
      store('meta').put(repository, 'repository')
      store('meta').put(connection, 'connection')
      store('meta').put(head, 'library')
      for (const [path, text] of documents) store('documents').put(text, path)
      for (const change of moved?.changes ?? []) store('outbox').put({ id: crypto.randomUUID(), change }, keyOf(change))
      return true
    })
  }

  async wipe(): Promise<void> {
    await this.run(Stores, 'readwrite', async store => {
      for (const name of Stores) store(name).clear()
    })
  }

  connection(): Promise<SavedConnection | null> {
    return this.run(['meta'], 'readonly', async store => await result(store('meta').get('connection')) ?? null)
  }

  async saveConnection(repository: string, connection: SavedConnection): Promise<void> {
    await this.write(repository, [], async store => void store('meta').put(connection, 'connection'))
  }

  /** Refused, like a write, once the storage belongs to another repository. */
  head(repository: string): Promise<SavedHead | null> {
    return this.run(['meta'], 'readonly', async store => {
      await requireRepository(store('meta'), repository)
      return await result(store('meta').get('library')) ?? null
    })
  }

  /** The library index and its slices, read together so that a sync in another tab cannot mix two versions. */
  library(): Promise<SavedLibrary | null> {
    return this.run(['meta', 'documents'], 'readonly', async store => {
      const saved = await result(store('meta').get('library'))
      if (!saved) return null
      const [paths, texts] = await Promise.all([
        result(store('documents').getAllKeys()), result(store('documents').getAll()),
      ])
      return { ...saved, documents: new Map(paths.map((path, index) => [path as string, texts[index]])) }
    })
  }

  outbox(): Promise<Waiting[]> {
    return this.run(['outbox'], 'readonly', store => result(store('outbox').getAll()))
  }

  /**
   * Keeps changes until they are sent. One about the same thing takes the place of an earlier one. [files] are those of
   * the changes, by asset id, where this browser is the only place that has them: both are stored, or neither.
   */
  async putChanges(repository: string, changes: readonly Change[], files: ReadonlyMap<string, Bytes> = new Map()): Promise<void> {
    await this.write(repository, ['outbox', 'files'], async store => {
      for (const [id, bytes] of files) store('files').put(bytes, id)
      for (const change of changes) {
        const old: Waiting | undefined = await result(store('outbox').get(keyOf(change)))
        if (old && old.change.at > change.at) continue
        // The library that is on GitHub still has what the user saw before the first of the two.
        const from = old?.change.kind === 'detail' && change.kind === 'detail' ? { from: old.change.from } : {}
        store('outbox').put({ id: crypto.randomUUID(), change: { ...change, ...from } }, keyOf(change))
      }
    })
  }

  /** Puts what became of a change in its place, unless a later one took it meanwhile. */
  async replaceChange(repository: string, waiting: Waiting): Promise<void> {
    await this.write(repository, ['outbox'], async store => {
      const now: Waiting | undefined = await result(store('outbox').get(keyOf(waiting.change)))
      if (now?.id === waiting.id) store('outbox').put(waiting, keyOf(waiting.change))
    })
  }

  /**
   * Switches to a new version whose slices are all here, and drops the slices it no longer uses. With it go the changes
   * that are now [sent], unless a later one took their place meanwhile. A library that is only in this browser gives its
   * new slices, and the [assets] that its books still use.
   */
  async saveLibrary(
    repository: string, saved: SavedHead & { manifest: string }, paths: ReadonlySet<string>, sent: readonly Waiting[] = [],
    own?: { texts: ReadonlyMap<string, string>; assets: ReadonlySet<string> },
  ): Promise<void> {
    await this.write(repository, ['documents', 'outbox', ...own ? ['files', 'covers'] as const : []], async store => {
      for (const [path, text] of own?.texts ?? []) store('documents').put(text, path)
      await forget(store('outbox'), sent)
      const edits = sent.map(({ change }) => change).filter(change => change.kind === 'detail')
      if (edits.length) {
        const keys = new Set(edits.map(keyOf))
        const older: Edit[] = await result(store('meta').get('edits')) ?? []
        store('meta').put([...edits, ...older.filter(edit => !keys.has(keyOf(edit)))].slice(0, MaxEdits), 'edits')
      }
      store('meta').put(saved, 'library')
      for (const path of await result(store('documents').getAllKeys())) {
        if (!paths.has(path as string)) store('documents').delete(path)
      }
      if (own) await removeOthers(store, own.assets, own.assets)
    })
  }

  /** Gives up changes that can no longer be sent. */
  async dropChanges(repository: string, gone: readonly Waiting[]): Promise<void> {
    await this.write(repository, ['outbox'], store => forget(store('outbox'), gone))
  }

  /** The changes to titles and the like that were sent last, to notice when another device undoes one. */
  edits(): Promise<Edit[]> {
    return this.run(['meta'], 'readonly', async store => await result(store('meta').get('edits')) ?? [])
  }

  async forgetEdits(repository: string, gone: readonly Edit[]): Promise<void> {
    const keys = new Set(gone.map(edit => `${keyOf(edit)} ${edit.at}`))
    await this.write(repository, [], async store => {
      const edits: Edit[] = await result(store('meta').get('edits')) ?? []
      store('meta').put(edits.filter(edit => !keys.has(`${keyOf(edit)} ${edit.at}`)), 'edits')
    })
  }

  async pageCounts(book: string, stamp: string): Promise<CountedLayout[]> {
    const all = await this.run(['meta'], 'readonly', async store => await result<CountedBook[] | undefined>(store('meta').get('pageCounts')) ?? [])
    return all.find(one => one.book === book && one.stamp === stamp)?.layouts ?? []
  }

  /** The books and layouts used last are kept. */
  async putPageCounts(repository: string, book: string, stamp: string, counted: CountedLayout): Promise<void> {
    await this.write(repository, [], async store => {
      const all = await result<CountedBook[] | undefined>(store('meta').get('pageCounts')) ?? []
      const old = all.find(one => one.book === book && one.stamp === stamp)?.layouts ?? []
      const layouts = [counted, ...old.filter(({ layout }) => layout !== counted.layout)].slice(0, MostLayouts)
      const others = all.filter(one => one.book !== book && one.stamp === stamp)
      store('meta').put([{ book, stamp, layouts }, ...others].slice(0, MostCountedBooks), 'pageCounts')
    })
  }

  document(path: string): Promise<string | undefined> {
    return this.run(['documents'], 'readonly', store => result(store('documents').get(path)))
  }

  async putDocument(repository: string, path: string, text: string): Promise<void> {
    await this.write(repository, ['documents'], async store => void store('documents').put(text, path))
  }

  /** A downloaded book, still encrypted, exactly as it was fetched. */
  file(assetId: string): Promise<Bytes | undefined> {
    return this.run(['files'], 'readonly', store => result(store('files').get(assetId)))
  }

  async putFile(repository: string, assetId: string, envelope: Bytes): Promise<void> {
    await this.write(repository, ['files'], async store => void store('files').put(envelope, assetId))
  }

  /** The books that are here without a network. */
  async fileIds(): Promise<Set<string>> {
    return new Set(await this.run(['files'], 'readonly', store => result(store('files').getAllKeys())) as string[])
  }

  async removeFiles(repository: string, assetIds: Iterable<string>): Promise<void> {
    await this.write(repository, ['files', 'outbox'], async store => {
      const needed = await waitingFiles(store)
      for (const id of assetIds) if (!needed.has(id)) store('files').delete(id)
    })
  }

  /** Drops books and covers that the library no longer has. */
  async keepOnly(repository: string, files: ReadonlySet<string>, covers: ReadonlySet<string>): Promise<void> {
    await this.write(repository, ['files', 'covers', 'outbox'], store => removeOthers(store, files, covers))
  }

  /** A cover as a small JPEG, decrypted. */
  cover(assetId: string): Promise<Bytes | undefined> {
    return this.run(['covers'], 'readonly', store => result(store('covers').get(assetId)))
  }

  async putCover(repository: string, assetId: string, thumbnail: Bytes): Promise<void> {
    await this.write(repository, ['covers'], async store => void store('covers').put(thumbnail, assetId))
  }

  fonts(): Promise<FontFile[]> {
    return this.run(['fonts'], 'readonly', store => result(store('fonts').getAll()))
  }

  /** Each takes the place of the same face of the same font. */
  async putFonts(fonts: readonly FontFile[]): Promise<void> {
    await this.run(['fonts'], 'readwrite', async store => {
      for (const font of fonts) store('fonts').put(font, `${font.family}/${font.weight}/${font.italic}`)
    })
  }

  async removeFont(family: string): Promise<void> {
    await this.run(['fonts'], 'readwrite', async store => {
      for (const key of await result(store('fonts').getAllKeys())) {
        if ((key as string).startsWith(`${family}/`)) store('fonts').delete(key)
      }
    })
  }

  /** The dictionaries that are here, in the order in which they are asked. */
  dictionaries(): Promise<About[]> {
    return this.run(['dictionaries'], 'readonly', async store => await result(store('dictionaries').get(DictionaryList)) ?? [])
  }

  /** The part of the dictionary [name] that [word] is in, if it is in any. */
  dictionaryPart(name: string, word: string): Promise<{ first: string; packed: Bytes } | null> {
    return this.run(['dictionaryParts'], 'readonly', async store => {
      const cursor = await result(store('dictionaryParts').openCursor(IDBKeyRange.bound([name], [name, word]), 'prev'))
      return cursor && { first: (cursor.key as string[])[1]!, packed: cursor.value }
    })
  }

  /** Each comes last, or takes the place of the one with its name. All are stored, or none if there is no room. */
  async putDictionaries(packs: readonly Pack[]): Promise<void> {
    await this.run(['dictionaries', 'dictionaryParts'], 'readwrite', async store => {
      const list: About[] = await result(store('dictionaries').get(DictionaryList)) ?? []
      for (const { about, parts } of packs) {
        store('dictionaryParts').delete(partsOf(about.name))
        for (const [first, packed] of parts) store('dictionaryParts').put(packed, [about.name, first])
        const at = list.findIndex(({ name }) => name === about.name)
        list.splice(at < 0 ? list.length : at, at < 0 ? 0 : 1, about)
      }
      store('dictionaries').put(list, DictionaryList)
    })
  }

  async removeDictionary(name: string): Promise<void> {
    await this.run(['dictionaries', 'dictionaryParts'], 'readwrite', async store => {
      store('dictionaryParts').delete(partsOf(name))
      const list: About[] = await result(store('dictionaries').get(DictionaryList)) ?? []
      store('dictionaries').put(list.filter(one => one.name !== name), DictionaryList)
    })
  }

  /** Moves it [by] so many places in the list. */
  async moveDictionary(name: string, by: number): Promise<void> {
    await this.run(['dictionaries'], 'readwrite', async store => {
      const list: About[] = await result(store('dictionaries').get(DictionaryList)) ?? []
      const at = list.findIndex(one => one.name === name)
      if (at < 0 || !list[at + by]) return
      list.splice(at + by, 0, ...list.splice(at, 1))
      store('dictionaries').put(list, DictionaryList)
    })
  }

  private write(repository: string, names: StoreName[], work: (store: (name: StoreName) => IDBObjectStore) => Promise<void>) {
    return this.run(['meta', ...names], 'readwrite', async store => {
      await requireRepository(store('meta'), repository)
      await work(store)
    })
  }

  /** Runs [work] in one transaction and waits until it is stored. If anything fails, none of it is. */
  private async run<T>(
    names: readonly StoreName[], mode: IDBTransactionMode, work: (store: (name: StoreName) => IDBObjectStore) => Promise<T>,
  ): Promise<T> {
    const transaction = this.db.transaction(names, mode)
    const stored = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve()
      transaction.onabort = () => reject(transaction.error ?? new Error('Saving in this browser was interrupted'))
    })
    const working = work(name => transaction.objectStore(name))
    working.catch(() => {
      try {
        transaction.abort()
      } catch {
        // It had already ended by itself.
      }
    })
    const [value] = await Promise.all([working, stored])
    return value
  }
}
