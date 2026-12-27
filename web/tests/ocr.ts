/** Recognised text as Android stores it (OcrSyncArchive.kt): an encrypted zip of pages, and a file that names it. */
import { createHash } from 'node:crypto'
import { crc32, deflateRawSync } from 'node:zlib'
import { assetPath, encryptEnvelope, passphraseKey } from '../src/crypto/envelope.ts'

/** Like Java's ZipOutputStream: the sizes come after the data, and are only in the central directory otherwise. */
export function javaZip(files: Record<string, string>): Buffer {
  const parts: Buffer[] = []
  const central: Buffer[] = []
  let at = 0
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text)
    const packed = deflateRawSync(data)
    const numbers = Buffer.alloc(12)
    ;[crc32(data), packed.length, data.length].forEach((value, index) => numbers.writeUInt32LE(value, index * 4))
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50)
    local.set([20, 0, 8, 8, 8, 0], 4)
    local.writeUInt16LE(name.length, 26)
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50)
    entry.set([20, 0, 20, 0, 8, 8, 8, 0], 4)
    entry.set(numbers, 16)
    entry.writeUInt16LE(name.length, 28)
    entry.writeUInt32LE(at, 42)
    central.push(entry, Buffer.from(name))
    const all = Buffer.concat([local, Buffer.from(name), packed, Buffer.from('504b0708', 'hex'), numbers])
    parts.push(all)
    at += all.length
  }
  const directory = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(central.length / 2, 8)
  end.writeUInt16LE(central.length / 2, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(at, 16)
  return Buffer.concat([...parts, directory, end])
}

/** Two words on one line of a page, 100 points from its top. */
export const recognizedPage = (first: string, second: string) =>
  JSON.stringify({ model: 1, joins: [], lines: [[[first, 72, 100, 200, 124, 90], [second, 210, 100, 340, 124, 90]]] })

export async function recognized(bookHash: string, pages: Record<number, string>, passphrase: string, about: object = {}): Promise<{ pointer: Buffer; path: string; envelope: Buffer }> {
  const zip = javaZip({
    'book.json': JSON.stringify({ version: 1, book: bookHash, pages: Object.keys(pages).length, ...about }),
    ...Object.fromEntries(Object.entries(pages).map(([index, json]) => [`${index}.json`, json])),
  })
  const sha256 = createHash('sha256').update(zip).digest('hex')
  const asset = { id: `ocr-asset-${sha256.slice(0, 16)}`, sha256, sizeBytes: zip.length, uploadedAt: 5 }
  const envelope = await encryptEnvelope(new Uint8Array(zip), await passphraseKey(passphrase), `vayana.ocr.v1:${bookHash}:${asset.id}:${sha256}:${zip.length}`)
  return { pointer: Buffer.from(JSON.stringify({ version: 1, bookHash, revision: sha256, updatedAt: 5, asset })), path: assetPath(asset), envelope: Buffer.from(envelope) }
}
