import type { ReaderEventName } from '../../src/reader/engine.ts'
import { epubDetails } from '../../src/library/details.ts'
import { ReaderHost } from '../../src/reader/host.ts'
import { sha256Hex } from '../../src/crypto/envelope.ts'
import { Store } from '../../src/store/db.ts'
import { GitHub } from '../../src/sync/github.ts'
import { loadLibrary, syncLibrary, type Library, type Sending } from '../../src/sync/library.ts'

const Watched: ReaderEventName[] = ['opened', 'relocate', 'selection', 'annotationTapped', 'searchResults', 'error']

const harness = {
  host: null as ReaderHost | null,
  events: [] as { type: string; payload: unknown }[],
  async open(url: string, cfi: string | null = null) {
    harness.host?.close()
    harness.events = []
    const host = harness.host = new ReaderHost(document.body)
    for (const type of Watched) host.on(type, payload => harness.events.push({ type, payload }))
    return host.open(await (await fetch(url)).blob(), cfi)
  },

  store: null as Store | null,
  library: null as Library | null,
  loadLibrary,
  sha256Hex,
  epubDetails: (text: string) => epubDetails(new DOMParser().parseFromString(text, 'application/xml')),
  async openStore() {
    harness.store = await Store.open()
  },
  /** Syncs as the app does, against the fake GitHub on this port of the test's PC. */
  async sync(port: string, sending?: Sending) {
    const github = new GitHub(
      { owner: 'reader', repository: 'library', branch: 'main', token: 'golden-token-not-real' }, `${location.origin}/api/${port}`)
    if (!await harness.store!.library()) await harness.store!.useRepository(github.id)
    const changed = await syncLibrary(harness.store!, github, harness.library, sending)
    harness.library = changed ?? harness.library
    return changed
  },
}
export type Harness = typeof harness
declare global { interface Window { harness: Harness } }
window.harness = harness
