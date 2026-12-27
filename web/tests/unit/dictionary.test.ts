import assert from 'node:assert/strict'
import test, { afterEach } from 'node:test'
import { languageOf, lookUp, parseEntry, plainText, wordIn } from '../../src/library/dictionary.ts'

// The cases of WikimediaParserTest.kt.
const parse = (root: unknown, language?: string) => parseEntry('word', root, 'https://example.org', language)
const usage = (partOfSpeech: string, ...definitions: string[]) => ({ partOfSpeech, language: 'Latin', definitions: definitions.map(definition => ({ definition })) })

test('definitions and examples are plain text', () => {
  const entry = parse({ en: [{ partOfSpeech: 'Noun', definitions: [
    { definition: 'A <a href="x">whispering</a> sound.', parsedExamples: [{ example: 'the <b>susurrus</b> of the leaves' }], examples: ['the <b>susurrus</b> of the leaves'] }, { definition: '' },
  ] }] })
  assert.deepEqual(entry!.senses, [{ part: 'noun', definition: 'A whispering sound.', examples: ['the susurrus of the leaves'] }])
  assert.equal(plainText('fish &amp; chips\n &#8212; &#x201C;hot&#x201d;'), 'fish & chips — “hot”')
})

test('the language of the book comes first, then English, then the others with their name', () => {
  const root = { en: [usage('Noun', 'a present')], de: [usage('Noun', 'poison')] }
  assert.equal(parse(root, 'de')!.senses[0]!.definition, 'poison')
  assert.equal(parse(root, 'ml')!.senses[0]!.definition, 'a present')
  assert.equal(parse(root)!.senses[0]!.definition, 'a present')
  assert.equal(parse({ la: [usage('Noun', 'whisper')] })!.senses[0]!.definition, '(Latin) whisper')
})

test('meanings of the word come before symbols, and none is no entry', () => {
  assert.deepEqual(parse({ en: [usage('Symbol', 'a sign'), usage('Verb', 'to do')] })!.senses.map(({ part, definition }) => [part, definition]), [['verb', 'to do'], [null, 'a sign']])
  for (const root of [{ en: [usage('Noun', ' <i></i> ')] }, {}, null, { en: 5 }]) assert.equal(parse(root), null)
})

test('only plain language codes are used', () => {
  assert.deepEqual(['ml-IN', 'PT_br', ' ta ', null, '', 'evil.example.com/'].map(languageOf), ['ml', 'pt', 'ta', null, null, null])
})

test('one word is looked up, never a passage', () => {
  assert.deepEqual(['“Quiet,”', 'don’t', 'well-known', 'വായന', 'two words', '1984', '', 'https://x.org'].map(wordIn), ['Quiet', 'don’t', 'well-known', 'വായന', null, null, null, null])
})

const network = globalThis.fetch
afterEach(() => { globalThis.fetch = network })

test('asks for the word as written, then in lower case, and sends nothing else', async () => {
  const asked: string[] = []
  globalThis.fetch = async (url, init) => {
    asked.push(String(url))
    assert.deepEqual([init!.credentials, init!.referrerPolicy, init!.redirect, init!.body], ['omit', 'no-referrer', 'error', undefined])
    return String(url).endsWith('/quiet') ? Response.json({ en: [usage('Adjective', 'Silent.')] }) : new Response('{}', { status: 404 })
  }
  const entry = await lookUp('Quiet', 'en', new AbortController().signal)
  assert.deepEqual(asked, ['Quiet', 'quiet'].map(word => `https://en.wiktionary.org/api/rest_v1/page/definition/${word}`))
  assert.deepEqual([entry!.word, entry!.address], ['quiet', 'https://en.wiktionary.org/wiki/quiet'])
  assert.equal(await lookUp('a/b?c', 'en', new AbortController().signal), null)
  assert.equal(asked.at(-1), 'https://en.wiktionary.org/api/rest_v1/page/definition/a%2Fb%3Fc')
  globalThis.fetch = async () => new Response('', { status: 503 })
  await assert.rejects(lookUp('quiet', 'en', new AbortController().signal))
})
