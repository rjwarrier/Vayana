import type { ReaderEventName } from '../../src/reader/engine.ts'
import { ReaderHost } from '../../src/reader/host.ts'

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
}
export type Harness = typeof harness
declare global { interface Window { harness: Harness } }
window.harness = harness
