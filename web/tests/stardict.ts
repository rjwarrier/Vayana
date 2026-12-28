/** Small made-up StarDict dictionaries in their own format, for the tests. */
import { gzipSync } from 'node:zlib'

const number = (value: number) => {
  const bytes = Buffer.alloc(4)
  bytes.writeUInt32BE(value)
  return bytes
}
/** In the order in which they are given. [facts] are lines for the .ifo file, [synonyms] other forms with the place of their word. */
export function starDict(name: string, articles: [word: string, article: string | Buffer][], facts = 'sametypesequence=m', synonyms: [form: string, place: number][] = []): Record<string, Buffer> {
  let at = 0
  const index = articles.map(([word, article]) => {
    const size = Buffer.byteLength(article)
    at += size
    return Buffer.concat([Buffer.from(`${word}\0`), number(at - size), number(size)])
  })
  return {
    'd.ifo': Buffer.from(`StarDict's dict ifo file\nversion=2.4.2\nbookname=${name}\nwordcount=${articles.length}\n${facts}\n`),
    'd.idx': Buffer.concat(index), 'd.dict': Buffer.concat(articles.map(([, article]) => Buffer.from(article as string))),
    ...synonyms.length && { 'd.syn': Buffer.concat(synonyms.map(([form, place]) => Buffer.concat([Buffer.from(`${form}\0`), number(place)]))) },
  }
}

export function tar(files: Record<string, Buffer>, folder = 'd/'): Buffer {
  const parts = Object.entries(files).flatMap(([name, data]) => {
    const header = Buffer.alloc(512)
    header.write(folder + name)
    header.write(data.length.toString(8).padStart(11, '0'), 124)
    header.write('0', 156)
    header.write('ustar', 257)
    return [header, data, Buffer.alloc((512 - data.length % 512) % 512)]
  })
  return Buffer.concat([...parts, Buffer.alloc(1024)])
}
export const tarGz = (files: Record<string, Buffer>) => gzipSync(tar(files))
