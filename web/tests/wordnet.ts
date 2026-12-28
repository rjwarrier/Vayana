/** A small made-up WordNet in its own format, for the tests. */
type Synset = [part: 'noun' | 'verb' | 'adj' | 'adv', words: string[], gloss: string]

export function wordNet(synsets: Synset[], exceptions: Record<string, string> = {}): Record<string, string> {
  const files: Record<string, string> = Object.fromEntries(Object.entries(exceptions).map(([part, lines]) => [`${part}.exc`, lines]))
  for (const part of ['noun', 'verb', 'adj', 'adv'] as const) {
    let data = '  1 This is a made-up licence.  \n'
    const index = new Map<string, string[]>()
    for (const [, words, gloss] of synsets.filter(([one]) => one === part)) {
      const at = String(Buffer.byteLength(data)).padStart(8, '0')
      data += `${at} 00 ${part[0]} ${words.length.toString(16).padStart(2, '0')} ${words.map(word => `${word} 0`).join(' ')} 000 | ${gloss}  \n`
      for (const word of words) index.set(word.toLowerCase(), [...index.get(word.toLowerCase()) ?? [], at])
    }
    files[`data.${part}`] = data
    // With one pointer symbol, which comes before the addresses.
    files[`index.${part}`] = `  1 This is a made-up licence.  \n${[...index].sort().map(([word, found]) => `${word} ${part[0]} ${found.length} 1 @ ${found.length} 0 ${found.join(' ')}  \n`).join('')}`
  }
  return files
}
