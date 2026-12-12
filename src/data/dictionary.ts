import { normalized } from './organize'

export type DictionaryEntry = [id: string, kana: string, englishGlosses: string[]]
const loaded = new Map<number, Promise<Record<string, DictionaryEntry[]>>>()

export function dictionaryBucket(key: string) {
  let hash = 0
  for (const letter of key) hash = (Math.imul(hash, 31) + letter.codePointAt(0)!) >>> 0
  return hash % 32
}

export async function lookupDictionary(expression: string) {
  const key = normalized(expression)
  if (!key || key.length > 60) return []
  const bucket = dictionaryBucket(key)
  let request = loaded.get(bucket)
  if (!request) {
    const file = 'dictionary/common-' + String(bucket).padStart(2, '0') + '.json'
    request = fetch(import.meta.env.BASE_URL + file).then(response => {
      if (!response.ok) throw new Error('词典数据暂时不可用。')
      return response.json() as Promise<Record<string, DictionaryEntry[]>>
    }).catch(error => {
      loaded.delete(bucket)
      throw error
    })
    loaded.set(bucket, request)
  }
  const entries = await request
  return Object.hasOwn(entries, key) ? entries[key] : []
}

export function segmentJapanese(text: string) {
  if (typeof Intl.Segmenter !== 'function') return []
  const segmenter = new Intl.Segmenter('ja', { granularity: 'word' })
  return [...new Set([...segmenter.segment(text)].filter(part => part.isWordLike && /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(part.segment)).map(part => part.segment))]
}
