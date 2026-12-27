import { crc32 } from 'node:zlib'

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
export function epub(spine: string[], files: Files): Buffer {
  const id = (name: string) => name.replace(/\W/g, '_')
  const items = Object.keys(files).map(name =>
    `<item id="${id(name)}" href="${name}" media-type="${types[name.split('.').pop()!] ?? 'application/xhtml+xml'}"/>`)
  return zip({
    mimetype: 'application/epub+zip',
    'META-INF/container.xml': '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    'content.opf': `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">test</dc:identifier><dc:title>Test book</dc:title><dc:language>en</dc:language></metadata><manifest>${items.join('')}</manifest><spine>${spine.map(name => `<itemref idref="${id(name)}"/>`).join('')}</spine></package>`,
    ...files,
  })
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

export function pdf(pages: number): Buffer {
  const objects = ['<</Type/Catalog/Pages 2 0 R>>',
    `<</Type/Pages/Count ${pages}/Kids[${Array.from({ length: pages }, (_, n) => `${4 + n * 2} 0 R`).join(' ')}]>>`,
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>']
  for (let n = 0; n < pages; n++) {
    const text = `BT /F1 24 Tf 72 700 Td (Page number ${n + 1} of the sample) Tj ET`
    objects.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F1 3 0 R>>>>/Contents ${5 + n * 2} 0 R>>`,
      `<</Length ${text.length}>>stream\n${text}\nendstream`)
  }
  let body = '%PDF-1.4\n'
  const offsets = objects.map((object, index) => {
    const at = body.length
    body += `${index + 1} 0 obj${object}endobj\n`
    return at
  })
  const xref = body.length
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(at => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}`
  return Buffer.from(`${body}trailer<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`)
}
