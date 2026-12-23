// 词库搜索：日语、读音、罗马音、变形和中文都能搜，最匹配的排在前面。
import { isInflected } from './inflect'
import { toHiragana } from './reading'
import { canonicalRomaji, kanaToRomaji, looseRomaji, romajiToKana } from './romaji'
import type { Entry } from './schema'
import { normalized } from './search-keys'

/** 数字越小越靠前；mention 表示只在例句、备注或来源里提到。 */
export const searchRank = { exact: 0, prefix: 1, inflected: 2, similar: 3, contains: 4, meaning: 5, mention: 6 } as const
export type SearchHit = { entry: Entry; rank: number }

type Keys = { words: string[]; meaning: string; meanings: string[]; mention: string; romaji: string[]; loose: string[] }
const cache = new WeakMap<Entry, Keys>()
// 开头的「〜」、括号不影响匹配。
const plain = (value: string) => toHiragana(normalized(value)).replace(/^[^\p{L}\p{N}]+/u, '')
function keysOf(entry: Entry): Keys {
  const cached = cache.get(entry)
  if (cached) return cached
  const words = [...new Set([plain(entry.text), plain(entry.reading)])].filter(Boolean)
  const kana = words.filter(word => /^[\p{Script=Hiragana}ー\s]+$/u.test(word))
  const romaji = kana.flatMap(word => [kanaToRomaji(word), ...(word.length > 2 && word.endsWith('は') ? [kanaToRomaji(word.slice(0, -1) + 'わ')] : [])])
  const meaning = normalized(entry.meaning)
  const keys = {
    words, meaning, romaji, loose: romaji.map(looseRomaji),
    meanings: meaning.split(/[；;，,、。/|（）()\s]+/u).filter(Boolean),
    mention: toHiragana([entry.example, entry.exampleMeaning, entry.note, entry.source].map(normalized).join('\n')),
  }
  cache.set(entry, keys)
  return keys
}

function prepare(query: string) {
  const text = toHiragana(normalized(query))
  // 只有假名和字母时按读音比较：「かいk」「kaik」一样。
  const sound = /^[\p{Script=Hiragana}ーa-zāīūēōâîûêô'’\s-]+$/u.test(text) ? canonicalRomaji(kanaToRomaji(text)) : ''
  const latin = Boolean(sound) && !/\p{Script=Hiragana}/u.test(text)
  return { text, sound, loose: looseRomaji(sound), kana: latin ? romajiToKana(text) : text }
}

function rankOf(entry: Entry, query: ReturnType<typeof prepare>) {
  const { text, sound, loose, kana } = query
  const keys = keysOf(entry)
  if (keys.words.includes(text) || keys.meanings.includes(text) || (sound && keys.romaji.includes(sound))) return searchRank.exact
  if (keys.words.some(word => word.startsWith(text)) || (sound && keys.romaji.some(word => word.startsWith(sound)))) return searchRank.prefix
  if (kana && keys.words.some(word => isInflected(kana, word))) return searchRank.inflected
  if (loose.length > 2 && keys.loose.some(word => word.startsWith(loose))) return searchRank.similar
  if (keys.words.some(word => word.includes(text)) || (sound.length > 2 && keys.romaji.some(word => word.includes(sound)))) return searchRank.contains
  if (keys.meaning.includes(text)) return searchRank.meaning
  return keys.mention.includes(text) ? searchRank.mention : undefined
}

/** 同样匹配时，短的在前，再按最近收录。 */
export function searchEntries(entries: Entry[], query: string): SearchHit[] {
  const prepared = prepare(query)
  if (!prepared.text) return []
  return entries.flatMap(entry => {
    const rank = rankOf(entry, prepared)
    return rank === undefined ? [] : [{ entry, rank }]
  }).sort((a, b) => a.rank - b.rank || a.entry.text.length - b.entry.text.length || b.entry.createdAt.localeCompare(a.entry.createdAt))
}
