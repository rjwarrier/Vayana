/** Installing the service worker and moving to a new version of the app (DESIGN.md 9). */

const supported = import.meta.env.PROD && 'serviceWorker' in navigator
const CheckEvery = 6 * 60 * 60_000

/** Calls [onUpdate] once a newer version is here and only waits to be used. */
export async function startOffline(onUpdate: (use: () => void) => void): Promise<void> {
  if (!supported) return
  let asked = false
  const { serviceWorker } = navigator
  if (serviceWorker.controller) {
    serviceWorker.addEventListener('controllerchange', () => {
      // Files of the old version are gone now. Another tab may be in the middle of a book, so it waits for the next page.
      if (asked) location.reload()
      else addEventListener('hashchange', () => location.reload(), { once: true })
    })
  }
  const registration = await serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`)
  const ready = () => {
    if (!registration.waiting || !serviceWorker.controller) return
    onUpdate(() => {
      asked = true
      registration.waiting?.postMessage('update')
    })
  }
  ready()
  registration.addEventListener('updatefound', () => registration.installing?.addEventListener('statechange', ready))
  setInterval(() => void registration.update().catch(() => undefined), CheckEvery)
}

/** The code for PDF pages is large, so it is only kept once there is a PDF to read. */
export async function keepPdfCode(): Promise<void> {
  if (!supported) return
  const { active } = await navigator.serviceWorker.ready
  const { port1, port2 } = new MessageChannel()
  const done = new Promise<boolean>(resolve => { port1.onmessage = event => resolve(event.data) })
  active!.postMessage('pdf', [port2])
  if (!await done) throw new Error('The PDF reader could not be kept')
}
