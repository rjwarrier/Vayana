/**
 * Everything this browser keeps (DESIGN.md 5). It is a copy of what is on GitHub: wiping it loses nothing.
 * All of it belongs to one repository, and every write names the one it is for. A sync that was still running when the
 * user disconnected or changed repository is then refused, instead of bringing the old data back.
 */
import type { Bytes } from '../bytes.ts'

const Version = 1
const Stores = ['meta', 'documents', 'files'] as const
type StoreName = typeof Stores[number]

/** The version of the library that is on this device. */
export interface SavedHead { commit: string; etag: string | null }
export interface SavedLibrary extends SavedHead { manifest: string; documents: Map<string, string> }

const result = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
})

export class Store {
  private readonly db: IDBDatabase

  private constructor(db: IDBDatabase) {
    this.db = db
    // Let a newer version of the app, opened in another tab, change the database.
    db.onversionchange = () => db.close()
  }

  static async open(): Promise<Store> {
    const request = indexedDB.open('vayana', Version)
    request.onupgradeneeded = ({ oldVersion }) => {
      if (oldVersion < 1) for (const name of Stores) request.result.createObjectStore(name)
    }
    return new Store(await result(request))
  }

  /** Makes [repository] the one this storage is for. What was kept for another is removed. */
  async useRepository(repository: string): Promise<void> {
    await this.run(Stores, 'readwrite', async store => {
      if (await result(store('meta').get('repository')) === repository) return
      for (const name of Stores) store(name).clear()
      store('meta').put(repository, 'repository')
    })
  }

  async wipe(): Promise<void> {
    await this.run(Stores, 'readwrite', async store => {
      for (const name of Stores) store(name).clear()
    })
  }

  head(): Promise<SavedHead | null> {
    return this.run(['meta'], 'readonly', async store => await result(store('meta').get('library')) ?? null)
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

  /** Switches to a new version whose slices are all here, and drops the slices it no longer uses. */
  async saveLibrary(repository: string, saved: SavedHead & { manifest: string }, paths: ReadonlySet<string>): Promise<void> {
    await this.write(repository, ['documents'], async store => {
      store('meta').put(saved, 'library')
      for (const path of await result(store('documents').getAllKeys())) {
        if (!paths.has(path as string)) store('documents').delete(path)
      }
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

  private write(repository: string, names: StoreName[], work: (store: (name: StoreName) => IDBObjectStore) => Promise<void>) {
    return this.run(['meta', ...names], 'readwrite', async store => {
      if (await result(store('meta').get('repository')) !== repository) {
        throw new Error('This browser is no longer connected to that repository')
      }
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
