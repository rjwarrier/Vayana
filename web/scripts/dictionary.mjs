// Fetches the offline dictionaries into public/dictionary, so that a build offers them: browsers may not fetch them from where they are published.
// Run `npm run dictionary` once before building, for all of them, or name some: `npm run dictionary en ml`. Git ignores the files.
import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { Offers } from '../src/library/dictionaries.ts'

const Release = 'https://github.com/rjwarrier/Vayana/releases/download/dictionaries-1/'
const WordNet = 'https://github.com/globalwordnet/english-wordnet/releases/download/2025-edition/english-wordnet-2025-index.sense-fixed.zip'
/** As published, by language, or by language and maker where there are two. All but the first are made by kindle/tools/build-dictionaries.py, on the main branch. */
const Sha256 = {
  en: '38b16326159f51853626b7d24a44c453fa88ab33f06fce5ec8fc5996d1c2be93',
  bn: '13957a327b2954c2570353a81f27b8933edd7532295d345176eaf463912cedf3',
  hi: '8f30c4596b76de75cb985797c88ee69fe1c018b1bd793262229666044cc0223d',
  kn: '62cbe1b900b23a46ed6be38bd7b66c9579743d3c8c7d2d8c8c8c1e66bb97da10',
  'ml-kurup': 'c1dc57aa04b64d5f9b52f0d75d666c893bf0f3d9ebca751fbaceec6b7ae42c89',
  ml: '08794255e4b7726e6a20ca3677b6d510aa43f4221818e0d1c601d8a605c7b02d',
  ta: 'ce77a437bd30f8fb013476ce7245ac6cb53663f1bcfbdf9639079ff7cf85fcd9',
  te: '6ef77f9bc57d6e965dfa46c1080cf82f6dbc9a6a51fd04381cf189e4adff051d',
  ur: '64bbd43e577e6aa3b2dcd71421be100c4619e15e04b3d7ffb065f26390573033',
}
const folder = new URL('../public/dictionary/', import.meta.url)

const wanted = process.argv.slice(2)
for (const code of wanted) if (!Object.hasOwn(Sha256, code)) throw new Error(`There is no dictionary "${code}". Choose from: ${Object.keys(Sha256).join(', ')}`)
await mkdir(folder, { recursive: true })
for (const { to, file: name } of Offers) {
  const code = name.includes('-kurup') ? 'ml-kurup' : to
  if (wanted.length && !wanted.includes(code)) continue
  const file = new URL(name, folder)
  const isRight = bytes => createHash('sha256').update(bytes).digest('hex') === Sha256[code]
  if (await readFile(file).then(isRight, () => false)) {
    console.log(`${name} is already here.`)
    continue
  }
  const response = await fetch(to === 'en' ? WordNet : Release + name, { signal: AbortSignal.timeout(300_000) })
  if (!response.ok) throw new Error(`${name} could not be fetched: ${response.status}`)
  const bytes = Buffer.from(await response.arrayBuffer())
  if (!isRight(bytes)) throw new Error(`${name} is not the file that was expected, so it was not kept.`)
  const partial = new URL(`${name}.partial`, folder)
  await writeFile(partial, bytes)
  await rename(partial, file)
  console.log(`${name} is ready.`)
}
console.log('Now build the site.')
