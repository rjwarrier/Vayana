// Fetches Open English WordNet into public/dictionary, so that a build offers it: browsers may not fetch it from its own site.
// Run with `npm run dictionary` once before building. Git ignores the file.
import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'

const Address = 'https://github.com/globalwordnet/english-wordnet/releases/download/2025-edition/english-wordnet-2025-index.sense-fixed.zip'
/** As published with the release. */
const Sha256 = '38b16326159f51853626b7d24a44c453fa88ab33f06fce5ec8fc5996d1c2be93'
const folder = new URL('../public/dictionary/', import.meta.url)
const file = new URL('english-wordnet-2025.zip', folder)
const isRight = bytes => createHash('sha256').update(bytes).digest('hex') === Sha256

if (await readFile(file).then(isRight, () => false)) {
  console.log('The dictionary is already here.')
} else {
  const response = await fetch(Address, { signal: AbortSignal.timeout(300_000) })
  if (!response.ok) throw new Error(`The dictionary could not be fetched: ${response.status}`)
  const bytes = Buffer.from(await response.arrayBuffer())
  if (!isRight(bytes)) throw new Error('The dictionary is not the file that was expected, so it was not kept.')
  await mkdir(folder, { recursive: true })
  const partial = new URL('english-wordnet-2025.zip.partial', folder)
  await writeFile(partial, bytes)
  await rename(partial, file)
  console.log('The dictionary is ready. Now build the site.')
}
