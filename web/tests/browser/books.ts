import { createHash } from 'node:crypto'
import { crc32, deflateSync } from 'node:zlib'

type Files = Record<string, string | Buffer>

/** A zip whose files are stored as they are. */
export function zip(files: Files): Buffer {
  const parts: Buffer[] = []
  const directory: Buffer[] = []
  let offset = 0
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content as string)
    const info = Buffer.alloc(26)
    info.writeUInt16LE(20, 0)
    info.writeUInt16LE(0x800, 2)
    info.writeUInt16LE(0x21, 8)
    info.writeUInt32LE(crc32(data), 10)
    info.writeUInt32LE(data.length, 14)
    info.writeUInt32LE(data.length, 18)
    info.writeUInt16LE(Buffer.byteLength(name), 22)
    parts.push(Buffer.from('PK\x03\x04'), info, Buffer.from(name), data)
    const tail = Buffer.alloc(14) // no comment, first disk, no attributes, then where the file starts
    tail.writeUInt32LE(offset, 10)
    directory.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), info, tail, Buffer.from(name))
    offset += 30 + Buffer.byteLength(name) + data.length
  }
  const central = Buffer.concat(directory)
  const end = Buffer.alloc(22)
  end.write('PK\x05\x06', 'latin1')
  end.writeUInt16LE(Object.keys(files).length, 8)
  end.writeUInt16LE(Object.keys(files).length, 10)
  end.writeUInt32LE(central.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...parts, central, end])
}

const types: Record<string, string> = { svg: 'image/svg+xml', js: 'text/javascript', html: 'text/html', bin: 'application/octet-stream' }

/** [files] sit next to content.opf; those named in [spine] are its chapters. */
export function epub(spine: string[], files: Files, language = 'en'): Buffer {
  const id = (name: string) => name.replace(/\W/g, '_')
  const items = Object.keys(files).map(name =>
    `<item id="${id(name)}" href="${name}" media-type="${types[name.split('.').pop()!] ?? 'application/xhtml+xml'}"${name === 'nav.xhtml' ? ' properties="nav"' : ''}/>`)
  return zip({
    mimetype: 'application/epub+zip',
    'META-INF/container.xml': '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    'content.opf': `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">test</dc:identifier><dc:title>Test book</dc:title><dc:language>${language}</dc:language></metadata><manifest>${items.join('')}</manifest><spine>${spine.map(name => `<itemref idref="${id(name)}"/>`).join('')}</spine></package>`,
    ...files,
  })
}

/** A PNG of one colour. */
export function png(width: number, height: number): Buffer {
  const crc = (data: Buffer) => {
    let value = ~0
    for (const byte of data) {
      value ^= byte
      for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0)
    }
    return ~value >>> 0
  }
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const [length, check] = [Buffer.alloc(4), Buffer.alloc(4)]
    length.writeUInt32BE(data.length)
    check.writeUInt32BE(crc(body))
    return Buffer.concat([length, body, check])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2], 8)
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 120)])
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(Array(height).fill(row)))), chunk('IEND', Buffer.alloc(0)),
  ])
}

const ran = (name: string) => `(top.ran=top.ran||[]).push('${name}')`
export const Probes = [
  'inline', 'onerror', 'own', 'third-party', 'book-file', 'svg', 'svg-chapter', 'no-head', 'frame', 'srcdoc', 'broken-html', 'link',
]

/** Tries every way in that the design names. Each probe that runs adds its name to `top.ran`. */
export function hostileBook(): Buffer {
  const page = (body: string, head = '<head><title>x</title></head>') =>
    `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml">${head}<body>${body}</body></html>`
  const svg = (name: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><script>${ran(name)}</script><text y="9">x</text></svg>`
  return epub(['one.xhtml', 'two.xhtml', 'three.svg', 'four.xhtml'], {
    'one.xhtml': page(`<p>One</p>
      <script>${ran('inline')}</script>
      <img src="missing.png" onerror="${ran('onerror')}" alt=""/>
      <script src="http://127.0.0.1:${process.env.PORT ?? '4173'}/probe/own.js"></script>
      <script src="https://third-party.invalid/third-party.js"></script>
      <script src="book.js"></script>
      <img src="https://third-party.invalid/pixel.png" alt=""/>
      <iframe src="inner.svg"></iframe><iframe src="inner.html"></iframe>
      <iframe srcdoc="&lt;script&gt;${ran('srcdoc')}&lt;/script&gt;"></iframe>
      <p><a id="link" href="java&#10;script:${ran('link')}">Link</a></p>`),
    'two.xhtml': page(`<p>Two</p><script>${ran('no-head')}</script>`, ''),
    'three.svg': svg('svg-chapter'),
    'four.xhtml': `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body><p>Four<br></p><img src=x onerror="${ran('broken-html')}"></body></html>`,
    'inner.svg': svg('svg'),
    'inner.html': `<!doctype html><p>Inner</p><script>${ran('frame')}</script>`,
    'book.js': ran('book-file'),
  })
}

const md5 = (...parts: Buffer[]) => createHash('md5').update(Buffer.concat(parts)).digest()

function rc4(key: Buffer, data: Buffer): Buffer {
  const state = Array.from({ length: 256 }, (_, index) => index)
  const swap = (a: number, b: number) => [state[a], state[b]] = [state[b]!, state[a]!]
  for (let i = 0, j = 0; i < 256; i++) swap(i, j = (j + state[i]! + key[i % key.length]!) & 255)
  let [i, j] = [0, 0]
  return data.map(byte => {
    i = (i + 1) & 255
    swap(i, j = (j + state[i]!) & 255)
    return byte ^ state[(state[i]! + state[j]!) & 255]!
  }) as Buffer
}

/** The oldest kind of PDF password, which needs the least code (PDF 1.7, 7.6.3). */
function protect(password: string) {
  const filler = Buffer.from('28BF4E5E4E758A4164004E56FFFA01082E2E00B6D0683E802F0CA9FE6453697A', 'hex')
  const user = Buffer.concat([Buffer.from(password), filler]).subarray(0, 32)
  const owner = rc4(md5(user).subarray(0, 5), user)
  const id = Buffer.from('made-up-document')
  const key = md5(user, owner, Buffer.from([252, 255, 255, 255]), id).subarray(0, 5)
  return {
    dictionary: `<</Filter/Standard/V 1/R 2/P -4/O<${owner.toString('hex')}>/U<${rc4(key, filler).toString('hex')}>>>`,
    trailer: `/ID[<${id.toString('hex')}><${id.toString('hex')}>]`,
    encrypt: (object: number, text: string) =>
      rc4(md5(key, Buffer.from([object, object >> 8, 0, 0, 0])).subarray(0, 10), Buffer.from(text, 'latin1')).toString('latin1'),
  }
}

/**
 * Pages come in groups of 20, as most programs write them. With one flat list, pdf.js visits every page before the one it
 * looks for.
 *
 * A [scanned] page only has a grey bar, and no words.
 * [padding] bytes that draw nothing are added to each page, as if it had a picture.
 */
export function pdf(pages: number, { padding = 0, password = '', outline = false, scanned = false } = {}): Buffer {
  const lock = password ? protect(password) : null
  const last = 4 + pages * 2
  const group = (page: number) => last + (outline ? 2 : 0) + Math.floor(page / 20)
  const groups = Array.from({ length: Math.ceil(pages / 20) }, (_, n) => n * 20)
  const objects = [`<</Type/Catalog/Pages 2 0 R${outline ? `/Outlines ${last} 0 R` : ''}>>`,
    `<</Type/Pages/Count ${pages}/Kids[${groups.map(first => `${group(first)} 0 R`).join(' ')}]>>`,
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>']
  for (let n = 0; n < pages; n++) {
    const plain = `${scanned ? '0.5 g 72 668 268 24 re f' : `BT /F1 24 Tf 72 700 Td (Page number ${n + 1} of the sample) Tj ET`}${padding ? `\n%${'x'.repeat(padding)}` : ''}`
    const text = lock ? lock.encrypt(5 + n * 2, plain) : plain
    objects.push(`<</Type/Page/Parent ${group(n)} 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F1 3 0 R>>>>/Contents ${5 + n * 2} 0 R>>`,
      `<</Length ${text.length}>>stream\n${text}\nendstream`)
  }
  if (outline) {
    objects.push(`<</First ${last + 1} 0 R/Last ${last + 1} 0 R/Count 1>>`,
      `<</Title(Halfway)/Parent ${last} 0 R/Dest[${4 + Math.floor(pages / 2) * 2} 0 R/Fit]>>`)
  }
  for (const first of groups) {
    const kids = Array.from({ length: Math.min(20, pages - first) }, (_, n) => `${4 + (first + n) * 2} 0 R`)
    objects.push(`<</Type/Pages/Parent 2 0 R/Count ${kids.length}/Kids[${kids.join(' ')}]>>`)
  }
  if (lock) objects.push(lock.dictionary)
  let body = '%PDF-1.4\n'
  const offsets = objects.map((object, index) => {
    const at = body.length
    body += `${index + 1} 0 obj${object}endobj\n`
    return at
  })
  const xref = body.length
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(at => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}`
  const locked = lock ? `/Encrypt ${objects.length} 0 R${lock.trailer}` : ''
  return Buffer.from(`${body}trailer<</Size ${objects.length + 1}/Root 1 0 R${locked}>>\nstartxref\n${xref}\n%%EOF`, 'latin1')
}
