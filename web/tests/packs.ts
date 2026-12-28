import type { Pack, ReadPart } from '../src/library/pack.ts'

/** As IndexedDB finds a part: the last key that is not after the word. */
export function reader({ parts }: Pack): ReadPart {
  const keys = [...parts.keys()]
  return async word => {
    const first = keys.findLast(key => key <= word)
    return first === undefined ? null : { first, packed: parts.get(first)! }
  }
}
