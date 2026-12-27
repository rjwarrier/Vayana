/**
 * Vayana's encrypted file (DESIGN.md 6.2), the same bytes as CloudAssetCipher.kt and the Kindle's crypto.lua:
 * `VAYANAA1`, version 1, salt (16), nonce (12), then AES-256-GCM ciphertext with its 16-byte tag.
 */
import type { Bytes } from '../bytes.ts'

export interface AssetReference { id: string; sha256: string; sizeBytes: number }

export const MaxAssetBytes = 60 * 1024 * 1024
export const SetupFileAad = 'vayana.github-sync-settings.v1'

const Magic = new TextEncoder().encode('VAYANAA1')
const Version = 1
const SaltStart = Magic.length + 1
const NonceStart = SaltStart + 16
const CiphertextStart = NonceStart + 12
const TagBytes = 16
const Iterations = 210_000

/** How much longer an encrypted file is than what it holds. */
export const EnvelopeOverhead = CiphertextStart + TagBytes

export class EnvelopeError extends Error {
  readonly reason: 'unsupported' | 'locked' | 'corrupt'

  constructor(reason: 'unsupported' | 'locked' | 'corrupt', message: string) {
    super(message)
    this.name = 'EnvelopeError'
    this.reason = reason
  }
}

/** The passphrase as a key that script cannot read back. It can be kept in IndexedDB. */
export async function passphraseKey(passphrase: string): Promise<CryptoKey> {
  if (!passphrase) throw new EnvelopeError('locked', 'Enter the sync passphrase')
  return crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey'])
}

const fileKey = (passphrase: CryptoKey, salt: Bytes, use: 'encrypt' | 'decrypt') =>
  crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: Iterations },
    passphrase, { name: 'AES-GCM', length: 256 }, false, [use],
  )

export async function encryptEnvelope(plaintext: Bytes, passphrase: CryptoKey, aad: string): Promise<Bytes> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const nonce = crypto.getRandomValues(new Uint8Array(12))
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce, additionalData: new TextEncoder().encode(aad) },
    await fileKey(passphrase, salt, 'encrypt'), plaintext,
  )
  const envelope = new Uint8Array(CiphertextStart + ciphertext.byteLength)
  envelope.set(Magic)
  envelope[Magic.length] = Version
  envelope.set(salt, SaltStart)
  envelope.set(nonce, NonceStart)
  envelope.set(new Uint8Array(ciphertext), CiphertextStart)
  return envelope
}

/** Books that were added before sync was set up are kept as they are. */
export const isEnvelope = (bytes: Bytes) => Magic.every((byte, index) => bytes[index] === byte)

export async function decryptEnvelope(
  envelope: Bytes, passphrase: CryptoKey, aad: string, maxBytes = MaxAssetBytes,
): Promise<Bytes> {
  if (envelope.length <= CiphertextStart + TagBytes || envelope.length > CiphertextStart + TagBytes + maxBytes ||
    !isEnvelope(envelope) || envelope[Magic.length] !== Version) {
    throw new EnvelopeError('unsupported', 'This is not a Vayana encrypted file, or it needs a newer version')
  }
  const key = await fileKey(passphrase, envelope.slice(SaltStart, NonceStart), 'decrypt')
  try {
    return new Uint8Array(await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: envelope.slice(NonceStart, CiphertextStart),
        additionalData: new TextEncoder().encode(aad),
      },
      key, envelope.subarray(CiphertextStart),
    ))
  } catch {
    // GCM cannot tell a wrong key from changed bytes.
    throw new EnvelopeError('locked', 'Wrong sync passphrase, or the encrypted file is damaged')
  }
}

export async function sha256Hex(bytes: Bytes): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('')
}

/** Where a book or cover is stored. Checked first: the reference comes from the repository. */
export function assetPath(asset: AssetReference): string {
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(asset.id) || !/^[a-f0-9]{64}$/.test(asset.sha256) ||
    !Number.isSafeInteger(asset.sizeBytes) || asset.sizeBytes <= 0 || asset.sizeBytes > MaxAssetBytes) {
    throw new EnvelopeError('unsupported', 'The book file reference is not valid')
  }
  return `vayana/assets/${asset.id.slice(0, 2)}/${asset.id.slice(2, 4)}/${asset.id}.bin`
}

const assetAad = (asset: AssetReference) => `vayana.asset.v1:${asset.id}:${asset.sha256}:${asset.sizeBytes}`

export async function decryptAsset(envelope: Bytes, asset: AssetReference, passphrase: CryptoKey): Promise<Bytes> {
  assetPath(asset)
  const plaintext = await decryptEnvelope(envelope, passphrase, assetAad(asset))
  if (plaintext.length !== asset.sizeBytes || await sha256Hex(plaintext) !== asset.sha256) {
    throw new EnvelopeError('corrupt', 'The book file does not match its checksum')
  }
  return plaintext
}

export async function encryptAsset(
  plaintext: Bytes, passphrase: CryptoKey,
): Promise<{ asset: AssetReference; envelope: Bytes }> {
  const asset = {
    id: crypto.randomUUID().replaceAll('-', ''), sha256: await sha256Hex(plaintext), sizeBytes: plaintext.length,
  }
  assetPath(asset)
  return { asset, envelope: await encryptEnvelope(plaintext, passphrase, assetAad(asset)) }
}
