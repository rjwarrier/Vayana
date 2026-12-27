export type Bytes = Uint8Array<ArrayBuffer>

/** Reads a stream to its end, giving up with [tooLarge] as soon as it passes [maxBytes]. */
export async function readAtMost(
  stream: ReadableStream<Bytes>, maxBytes: number, tooLarge: () => Error,
): Promise<Bytes> {
  const chunks: Bytes[] = []
  let size = 0
  const reader = stream.getReader()
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    size += next.value.length
    if (size > maxBytes) {
      await reader.cancel()
      throw tooLarge()
    }
    chunks.push(next.value)
  }
  const result = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    result.set(chunk, offset)
    offset += chunk.length
  }
  return result
}
