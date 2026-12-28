/** The offline dictionaries: those that the site offers, and what is in a file of the user's own. Words never leave the browser for them. */
import { readAtMost, type Bytes } from '../bytes.ts'
import { openZip } from '../sync/zip.ts'
import { DictionaryError, streamOf, type About, type Pack } from './pack.ts'
import { readStarDict } from './stardict.ts'
import { readWordNet, WordNetName, WordNetSite } from './wordnet.ts'

/** [name] is what its file calls itself, and how it is known once it is here. [to] is the language it explains English words in. */
export interface Offered { name: string; to: string; file: string; bytes: number; words: number; credit: string; site: string }
/** Where `npm run dictionary` puts the files for the build. */
export const Folder = 'dictionary/'
const CC = 'CC BY-SA 4.0'
export const Offers: readonly Offered[] = [
  { name: WordNetName, to: 'en', file: 'english-wordnet-2025.zip', bytes: 9_616_299, words: 0, credit: 'Open English WordNet, CC BY 4.0', site: WordNetSite },
  { name: 'English-Bengali (Wiktionary)', to: 'bn', file: 'english-bengali.tar.gz', bytes: 1_664_483, words: 36_266, credit: `Wiktionary, ${CC}`, site: 'https://bn.wiktionary.org' },
  { name: 'English-Hindi (FreeDict)', to: 'hi', file: 'english-hindi.tar.gz', bytes: 434_425, words: 22_869, credit: 'FreeDict, GPL 2.0 or later', site: 'https://freedict.org' },
  { name: 'English-Kannada (Wiktionary)', to: 'kn', file: 'english-kannada.tar.gz', bytes: 1_215_144, words: 30_799, credit: `Wiktionary, ${CC}`, site: 'https://kn.wiktionary.org' },
  { name: 'English-Malayalam (E.K. Kurup)', to: 'ml', file: 'english-malayalam-kurup.tar.gz', bytes: 2_982_493, words: 16_952, credit: `E.K. Kurup, ${CC}`, site: 'https://olam.in/p/open/ekkurup' },
  { name: 'English-Malayalam (Olam)', to: 'ml', file: 'english-malayalam.tar.gz', bytes: 2_273_484, words: 59_074, credit: 'Olam, ODbL 1.0', site: 'https://olam.in/open/enml/' },
  { name: 'English-Tamil (Wiktionary)', to: 'ta', file: 'english-tamil.tar.gz', bytes: 6_831_181, words: 276_232, credit: `Wiktionary, ${CC}`, site: 'https://ta.wiktionary.org' },
  { name: 'English-Telugu (Wiktionary)', to: 'te', file: 'english-telugu.tar.gz', bytes: 2_193_873, words: 28_361, credit: `Wiktionary, ${CC}`, site: 'https://te.wiktionary.org' },
  { name: 'English-Urdu (Wiktionary)', to: 'ur', file: 'english-urdu.tar.gz', bytes: 518_802, words: 23_359, credit: `Wiktionary, ${CC}`, site: 'https://ur.wiktionary.org' },
]
export const offerOf = (name: string) => Offers.find(offer => offer.name === name)

/** Whether it can have the words of a book in [language]. One that does not say what it is for is always asked. */
export const isFor = ({ from }: About, language: string) => from === null || from === language

export const MostBytes = 128 * 1024 * 1024
const MostUnpacked = 256 * 1024 * 1024
const large = () => new DictionaryError('large')

const startsWith = (bytes: Bytes, ...start: number[]) => start.every((byte, index) => bytes[index] === byte)
const isGzip = (bytes: Bytes) => startsWith(bytes, 0x1f, 0x8b)
const isZip = (bytes: Bytes) => startsWith(bytes, 0x50, 0x4b)
const isTar = (bytes: Bytes) => bytes.length > 512 && new TextDecoder().decode(bytes.subarray(257, 262)) === 'ustar'
/** xz, bzip2, Zstandard, 7-Zip and RAR, which browsers cannot open. */
const isForeign = (bytes: Bytes) => [[0xfd, 0x37, 0x7a, 0x58, 0x5a], [0x42, 0x5a, 0x68], [0x28, 0xb5, 0x2f, 0xfd], [0x37, 0x7a, 0xbc, 0xaf], [0x52, 0x61, 0x72, 0x21]]
  .some(start => startsWith(bytes, ...start))
const gunzip = (bytes: Bytes) => readAtMost(streamOf(bytes).pipeThrough(new DecompressionStream('gzip')), MostUnpacked, large)
const baseName = (path: string) => path.split('/').at(-1)!

type Files = Map<string, () => Promise<Bytes>>

/** The files in a zip. Other programs may write a comment after the end, which openZip does not expect. */
function filesInZip(zip: Bytes): Files {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
  let end = zip.length - 22
  while (end >= 0 && end > zip.length - 22 - 0xffff && view.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) throw new DictionaryError()
  return openZip(zip.subarray(0, end + 22) as Bytes, MostUnpacked, large)
}

/** The files in a tar, with the two ways of writing a long name. */
function filesInTar(tar: Bytes): Files {
  const files: Files = new Map()
  const decoder = new TextDecoder()
  const field = (at: number, size: number) => decoder.decode(tar.subarray(at, at + size)).split('\0')[0]!
  let longName = ''
  for (let at = 0; at + 512 <= tar.length && tar[at];) {
    const size = parseInt(field(at + 124, 12).trim() || '0', 8)
    const start = at + 512
    if (!(size >= 0) || start + size > tar.length) throw new DictionaryError()
    const type = String.fromCharCode(tar[at + 156]!)
    if (type === 'L') longName = field(start, size)
    else if (type === 'x') longName = /(?:^|\n)\d+ path=([^\n]*)/.exec(decoder.decode(tar.subarray(start, start + size)))?.[1] ?? ''
    else {
      if (type === '0' || type === '\0') files.set(longName || field(at, 100), async () => tar.slice(start, start + size))
      longName = ''
    }
    at = start + Math.ceil(size / 512) * 512
  }
  return files
}

/** Every dictionary in one archive, or in the files of one that is not packed. Throws a DictionaryError when there is none. */
export async function readDictionaries(chosen: ReadonlyMap<string, Bytes>): Promise<Pack[]> {
  try {
    let files: Files = new Map([...chosen].map(([name, bytes]) => [name, async () => bytes]))
    const [only] = chosen.values()
    if (only && chosen.size === 1) {
      if (isForeign(only)) throw new DictionaryError('archive')
      // Some servers unpack the outer layer on the way.
      const inner = isGzip(only) ? await gunzip(only) : only
      if (isZip(inner)) files = filesInZip(inner)
      else if (isTar(inner)) files = filesInTar(inner)
    }
    const names = new Map([...files.keys()].map(path => [baseName(path), path]))
    if (names.has('index.noun')) return [await readWordNet(new Map([...names].map(([name, path]) => [name, files.get(path)!])))]
    const facts = [...files.keys()].filter(path => /\.ifo$/i.test(path) && !baseName(path).startsWith('.'))
    if (!facts.length) throw new DictionaryError([...files.keys()].some(path => /\.(?:idx|dict|dz|syn)$/i.test(path)) ? 'incomplete' : 'refused')
    const found: Pack[] = []
    for (const path of facts) {
      const stem = path.slice(0, -4)
      const read = async (...endings: string[]) => {
        const file = endings.map(ending => files.get(stem + ending)).find(Boolean)
        const bytes = await file?.()
        return bytes && isGzip(bytes) ? gunzip(bytes) : bytes // a .dz is a gzip that can also be read in the middle
      }
      const [index, articles, synonyms] = [await read('.idx', '.idx.gz'), await read('.dict', '.dict.dz'), await read('.syn', '.syn.dz', '.syn.gz')]
      if (!index || !articles) throw new DictionaryError('incomplete')
      const pack = await readStarDict((await read('.ifo'))!, index, articles, synonyms ?? null)
      const offer = offerOf(pack.about.name)
      found.push(offer ? { ...pack, about: { ...pack.about, from: 'en', to: offer.to } } : pack)
    }
    return found
  } catch (error) {
    throw error instanceof DictionaryError ? error : new DictionaryError()
  }
}
