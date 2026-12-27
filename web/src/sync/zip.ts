/**
 * The zips Vayana writes. A snapshot slice has one entry, always called annotations.json, of at most 16 MiB unpacked
 * (zipSnapshotJson and unzipSnapshotJson in RemotePortableSnapshotStore.kt). Recognised text has one for each page.
 */
import { readAtMost, type Bytes } from '../bytes.ts'

export const MaxSliceBytes = 16 * 1024 * 1024
const SliceName = 'annotations.json'
const EntryName = new TextEncoder().encode(SliceName)
const LocalHeader = 0x04034b50
const CentralHeader = 0x02014b50
const EndRecord = 0x06054b50
const Deflated = 8
const FixedDate = 0x21 // 1980-01-01: the same records always give the same file

const Crc = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
  return value
})
function crc32(bytes: Bytes): number {
  let crc = 0xffffffff
  for (const byte of bytes) crc = Crc[(crc ^ byte) & 0xff]! ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

const tooLarge = () => new Error('The sync file is larger than 16 MiB when unpacked')
const streamOf = (bytes: Bytes) => new Blob([bytes]).stream() as ReadableStream<Bytes>

export async function zipSlice(json: string): Promise<Bytes> {
  const data = new TextEncoder().encode(json)
  if (data.length > MaxSliceBytes) throw tooLarge()
  const packed = await readAtMost(streamOf(data).pipeThrough(new CompressionStream('deflate-raw')), Infinity, tooLarge)
  const crc = crc32(data)
  const localBytes = 30 + EntryName.length
  const centralBytes = 46 + EntryName.length
  const zip = new Uint8Array(localBytes + packed.length + centralBytes + 22)
  const view = new DataView(zip.buffer)
  /** Version, flags, method, time, date, crc, sizes and name length: the same in both headers. */
  const describe = (at: number) => {
    view.setUint16(at, 20, true)
    view.setUint16(at + 4, Deflated, true)
    view.setUint16(at + 8, FixedDate, true)
    view.setUint32(at + 10, crc, true)
    view.setUint32(at + 14, packed.length, true)
    view.setUint32(at + 18, data.length, true)
    view.setUint16(at + 22, EntryName.length, true)
  }
  view.setUint32(0, LocalHeader, true)
  describe(4)
  zip.set(EntryName, 30)
  zip.set(packed, localBytes)
  const central = localBytes + packed.length
  view.setUint32(central, CentralHeader, true)
  view.setUint16(central + 4, 20, true)
  describe(central + 6)
  zip.set(EntryName, central + 46)
  const end = central + centralBytes
  view.setUint32(end, EndRecord, true)
  view.setUint16(end + 8, 1, true)
  view.setUint16(end + 10, 1, true)
  view.setUint32(end + 12, centralBytes, true)
  view.setUint32(end + 16, central, true)
  return zip
}

/**
 * The files in [zip], each unpacked only when it is asked for: a scanned book has one for every page. None may be larger
 * than [maxBytes] unpacked.
 */
export function openZip(zip: Bytes, maxBytes: number, tooLarge = () => new Error('A file in the zip is too large')): Map<string, () => Promise<Bytes>> {
  const damaged = () => new Error('The sync file is damaged')
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
  const end = zip.length - 22 // Vayana never writes a zip comment
  if (end < 0 || view.getUint32(end, true) !== EndRecord) throw damaged()
  const files = new Map<string, () => Promise<Bytes>>()
  const directory = view.getUint32(end + 16, true)
  let at = directory
  for (let left = view.getUint16(end + 10, true); left > 0; left--) {
    // Java leaves the sizes in the local header empty, so they are read from the central directory.
    if (at + 46 > end || view.getUint32(at, true) !== CentralHeader) throw damaged()
    const method = view.getUint16(at + 10, true)
    const crc = view.getUint32(at + 16, true)
    const packedBytes = view.getUint32(at + 20, true)
    const dataBytes = view.getUint32(at + 24, true)
    const nameBytes = view.getUint16(at + 28, true)
    const local = view.getUint32(at + 42, true)
    const next = at + 46 + nameBytes + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
    if (next > end || (method !== Deflated && method !== 0)) throw damaged()
    if (local + 30 > directory || view.getUint32(local, true) !== LocalHeader) throw damaged()
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
    if (start + packedBytes > directory) throw damaged()
    const name = new TextDecoder().decode(zip.subarray(at + 46, at + 46 + nameBytes))
    if (files.has(name)) throw damaged()
    files.set(name, async () => {
      const packed = zip.slice(start, start + packedBytes)
      // The size field is only a claim, so the limit is applied to what actually comes out.
      const stream = method === Deflated ? streamOf(packed).pipeThrough(new DecompressionStream('deflate-raw')) : streamOf(packed)
      const data = await readAtMost(stream, maxBytes, tooLarge)
      if (data.length !== dataBytes || crc32(data) !== crc) throw damaged()
      return data
    })
    at = next
  }
  return files
}

export async function unzipSlice(zip: Bytes): Promise<string> {
  const files = openZip(zip, MaxSliceBytes, tooLarge)
  const slice = files.get(SliceName)
  if (!slice || files.size !== 1) throw new Error('The sync file is damaged')
  return new TextDecoder('utf-8', { fatal: true }).decode(await slice())
}
