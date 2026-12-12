import { z } from 'zod'
import { parseBackup, type Backup } from './backup'

const format = 'kotoba-os-encrypted'
const iterations = 600_000
const encoder = new TextEncoder()
const decoder = new TextDecoder()
const additionalData = encoder.encode('kotoba-os-encrypted:1')
const base64 = /^[A-Za-z0-9+/]*={0,2}$/
const envelope = z.strictObject({
  format: z.literal(format),
  version: z.literal(1),
  kdf: z.literal('PBKDF2-SHA256'),
  iterations: z.literal(iterations),
  cipher: z.literal('AES-GCM-256'),
  salt: z.string().length(24).regex(base64),
  iv: z.string().length(16).regex(base64),
  ciphertext: z.string().min(24).regex(base64),
})
export type EncryptedBackup = z.infer<typeof envelope>

function fromBase64(value: string) {
  return Uint8Array.from(atob(value), character => character.charCodeAt(0))
}

function toBase64(value: Uint8Array) {
  const blocks: string[] = []
  for (let start = 0; start < value.length; start += 8192) {
    blocks.push(String.fromCharCode(...value.subarray(start, start + 8192)))
  }
  return btoa(blocks.join(''))
}

export function isEncryptedBackup(value: unknown) {
  return typeof value === 'object' && value !== null && 'format' in value && value.format === format
}

async function keyFor(password: string, salt: Uint8Array<ArrayBuffer>, usage: KeyUsage) {
  if (!crypto.subtle) throw new Error('当前浏览器环境不支持备份加密，请使用 HTTPS。')
  const material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material, { name: 'AES-GCM', length: 256 }, false, [usage],
  )
}

export async function encryptBackup(backup: Backup, password: string): Promise<EncryptedBackup> {
  if ([...password].length < 12 || !password.trim()) throw new Error('请使用至少 12 个字符的备份口令。')
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await keyFor(password, salt, 'encrypt')
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, encoder.encode(JSON.stringify(backup)))
  return { format, version: 1, kdf: 'PBKDF2-SHA256', iterations, cipher: 'AES-GCM-256', salt: toBase64(salt), iv: toBase64(iv), ciphertext: toBase64(new Uint8Array(encrypted)) }
}

export async function decryptBackup(value: unknown, password: string): Promise<Backup> {
  const parsed = envelope.safeParse(value)
  if (!parsed.success) throw new Error('无法识别此加密备份的格式或版本。')
  if (!password) throw new Error('请输入备份口令。')
  let decrypted: ArrayBuffer
  try {
    const salt = fromBase64(parsed.data.salt)
    const iv = fromBase64(parsed.data.iv)
    if (salt.length !== 16 || iv.length !== 12) throw new Error('invalid salt or nonce')
    const key = await keyFor(password, salt, 'decrypt')
    decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData }, key, fromBase64(parsed.data.ciphertext))
  } catch {
    throw new Error('口令不正确，或备份文件已损坏。')
  }
  return parseBackup(JSON.parse(decoder.decode(decrypted)))
}
