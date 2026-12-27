import assert from 'node:assert/strict'
import test, { beforeEach } from 'node:test'
import { pickVoice, ReadAloud, voicesFor, type Chunk } from '../../src/reader/aloud.ts'

const voice = (voiceURI: string, lang: string, localService: boolean) => ({ voiceURI, name: voiceURI, lang, localService, default: false })
const voices = [voice('cloud', 'en-US', false), voice('own', 'en_GB', true), voice('german', 'de-DE', true), voice('malayalam', 'ml-IN', false)]

test('a voice that needs the internet is never used unless it was chosen', () => {
  assert.deepEqual(voicesFor(voices, 'en').map(({ name }) => name), ['own', 'cloud'])
  assert.equal(pickVoice(voices, 'en', undefined)!.name, 'own')
  assert.equal(pickVoice(voices, 'en', 'cloud')!.name, 'cloud')
  assert.equal(pickVoice(voices, 'ml', undefined), null)
  assert.equal(pickVoice(voices, 'ml', 'malayalam')!.name, 'malayalam')
  assert.equal(pickVoice(voices, 'en', 'german')!.name, 'own')
})

interface Speech { text: string; rate: number; onstart(): void; onend(): void; onboundary(event: object): void; onerror(event: object): void }
let speaking: Speech[]
beforeEach(() => {
  speaking = []
  Object.assign(globalThis, {
    SpeechSynthesisUtterance: class { text: string; constructor(text: string) { this.text = text } },
    speechSynthesis: { speak: (speech: Speech) => { speaking.push(speech) }, cancel: () => undefined },
  })
})
const settle = () => new Promise(resolve => setTimeout(resolve, 40))
const chunk = (...texts: string[]): Chunk => ({ sentences: texts.map(text => ({ id: text, text, pauseBeforeMs: 0 })), endOfBook: false })
const End: Chunk = { sentences: [], endOfBook: true }

function reading(chunks: Chunk[]) {
  const marks: string[] = []
  const states: string[] = []
  let left = [...chunks]
  const next = async () => left.shift() ?? End
  const reader = new ReadAloud(
    { start: async () => { left = [...chunks]; return next() }, next, mark: (id, start, end) => marks.push(`${id}:${start}-${end}`), stop: () => marks.push('stop') },
    (state, problem) => states.push(problem ? `${state} ${problem}` : state), () => undefined,
  )
  return { reader, marks, states }
}
const say = async () => {
  await settle()
  const speech = speaking.at(-1)!
  speech.onstart()
  speech.onend()
  await settle()
}

test('says one sentence after another, over chapters, and stops at the end', async () => {
  const { reader, marks, states } = reading([chunk('One.', 'Two.'), chunk(), chunk('Three.')])
  void reader.start(null)
  for (let count = 0; count < 3; count++) await say()
  assert.deepEqual(speaking.map(({ text }) => text), ['One.', 'Two.', 'Three.'])
  assert.deepEqual(marks, ['One.:0-4', 'Two.:0-4', 'Three.:0-6', 'stop'])
  assert.deepEqual(states, ['playing', 'off'])
})

test('marks the word that is said, where the voice tells', async () => {
  const { reader, marks } = reading([chunk('One two.')])
  void reader.start(null)
  await settle()
  speaking[0]!.onstart()
  speaking[0]!.onboundary({ name: 'word', charIndex: 4, charLength: 3 })
  speaking[0]!.onboundary({ name: 'sentence', charIndex: 0, charLength: 8 })
  assert.deepEqual(marks, ['One two.:0-8', 'One two.:4-7'])
  reader.stop()
})

test('a pause says the sentence again, and a late event of the old one counts for nothing', async () => {
  const { reader, states } = reading([chunk('One.', 'Two.')])
  void reader.start(null)
  await settle()
  reader.pause()
  speaking[0]!.onend()
  speaking[0]!.onerror({ error: 'interrupted' })
  await settle()
  assert.equal(speaking.length, 1)
  reader.resume()
  await say()
  await settle()
  assert.deepEqual(speaking.map(({ text }) => text), ['One.', 'One.', 'Two.'])
  assert.deepEqual(states, ['playing', 'paused', 'playing'])
  // Another speed counts at once.
  reader.use(voices[1] as SpeechSynthesisVoice, 1.5)
  await settle()
  assert.deepEqual([speaking.at(-1)!.text, speaking.at(-1)!.rate], ['Two.', 1.5])
  reader.stop()
})

test('stopping while paused, or starting elsewhere, ends the first reading', async () => {
  const { reader, states } = reading([chunk('One.', 'Two.')])
  void reader.start(null)
  await settle()
  reader.pause()
  await settle()
  reader.stop()
  await settle()
  assert.deepEqual(states, ['playing', 'paused', 'off'])
  void reader.start('there')
  await settle()
  void reader.start('elsewhere')
  await say()
  assert.deepEqual(speaking.map(({ text }) => text), ['One.', 'One.', 'One.', 'Two.'])
  reader.stop()
})

test('says why it stopped: a broken voice, or a book of pictures', async () => {
  const broken = reading([chunk('One.')])
  void broken.reader.start(null)
  await settle()
  speaking[0]!.onerror({ error: 'network' })
  await settle()
  assert.deepEqual(broken.states, ['playing', 'off failed'])
  const pictures = reading(Array.from({ length: 50 }, () => chunk()))
  await pictures.reader.start(null)
  assert.deepEqual(pictures.states, ['playing', 'off nothing'])
})
