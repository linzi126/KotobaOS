// 离线词典查询：输入时模糊搜索（写法、读音、中文意思），详情合并 JLPT 词库、JLPT 中文词典和日语解释。
// 数据见 public/lookup/NOTICE.txt。全部在本机完成，不联网查询。
import { dictionaryBucket } from './dictionary'
import { deckNote, jlptLevels, loadLevel, lookupDeck, type DeckWord } from './jlpt-deck'
import { lookupJlpt } from './jlpt'
import { normalized } from './search-keys'

/** [写法, 读音, 级别 5..1（N5..N1，0 未知）, 标记（c = 常用）] */
export type IndexRow = [word: string, reading: string, level: number, flag: string]
export type Hit = { word: string; reading: string; level: string; meaning?: string; score: number }
export type JaEntry = { pos: string; definitions: string[]; examples: string[] }
export type LookupDetail = {
  word: string; reading: string; level: string; pos: string
  meaning: string; meaningChecked: boolean; note: string
  definitions: string[]
  examples: { ja: string; zh: string }[]
}

const base = () => import.meta.env.BASE_URL + 'lookup/'
const kana = /[\p{Script=Hiragana}\p{Script=Katakana}ー]/u
const han = /\p{Script=Han}/u

export function levelName(level: number) { return level >= 1 && level <= 5 ? 'N' + level : '' }

type Prepared = { rows: IndexRow[]; words: string[]; readings: string[] }
let index: Promise<Prepared> | undefined

export function prepareIndex(rows: IndexRow[]): Prepared {
  return { rows, words: rows.map(row => normalized(row[0])), readings: rows.map(row => normalized(row[1])) }
}

export function loadIndex(): Promise<Prepared> {
  index ??= fetch(base() + 'index.json').then(response => {
    if (!response.ok) throw new Error('词典暂时打不开，请检查网络后重试。')
    return response.json() as Promise<IndexRow[]>
  }).then(prepareIndex).catch(error => { index = undefined; throw error })
  return index
}

/**
 * 写法或读音：完全一致 0 分，开头一致 1 分，包含 2 分；同分按常用程度（索引顺序）。
 * 中文：在 JLPT 词库的中文意思里找（3 分），完全一致的义项优先。
 */
export function searchPrepared(data: Prepared, query: string, deck: DeckWord[] = [], limit = 20): Hit[] {
  const key = normalized(query.trim())
  if (!key) return []
  const hits: Hit[] = []
  const seen = new Set<string>()
  const push = (hit: Hit) => {
    const id = hit.word + '|' + hit.reading
    if (seen.has(id)) return
    seen.add(id)
    hits.push(hit)
  }
  for (const score of [0, 1, 2]) {
    for (let i = 0; i < data.rows.length && hits.length < limit * 3; i++) {
      const word = data.words[i]
      const reading = data.readings[i]
      const match = score === 0 ? word === key || reading === key
        : score === 1 ? word.startsWith(key) || (reading !== '' && reading.startsWith(key))
          : key.length >= 2 && (word.includes(key) || reading.includes(key))
      if (!match) continue
      const [w, r, level] = data.rows[i]
      push({ word: w, reading: r, level: levelName(level), score })
    }
  }
  // 中文意思：没有假名、且词表里找不到时也能用中文反查。
  if (!kana.test(key) && deck.length) {
    const term = query.trim()
    const matches = deck.filter(item => item.meaning.includes(term))
    const exact = (item: DeckWord) => item.meaning.split(/[；;，,、]/u).some(part => part.replace(/[（(].*?[)）]/gu, '').trim() === term)
    matches.sort((a, b) => Number(exact(b)) - Number(exact(a)))
    for (const item of matches.slice(0, limit)) push({ word: item.text.replace(/^〜|〜$/gu, ''), reading: item.reading, level: item.level, meaning: item.meaning, score: 3 })
  }
  hits.sort((a, b) => a.score - b.score)
  return hits.slice(0, limit)
}

let deckWords: Promise<DeckWord[]> | undefined
function allDeckWords() {
  deckWords ??= Promise.all(jlptLevels.map(loadLevel)).then(levels => levels.flat()).catch(error => { deckWords = undefined; throw error })
  return deckWords
}

export async function searchWords(query: string, limit = 20) {
  const [data, deck] = await Promise.all([loadIndex(), allDeckWords().catch(() => [] as DeckWord[])])
  return searchPrepared(data, query, han.test(query) || !kana.test(query) ? deck : [], limit)
}

const jaBuckets = new Map<number, Promise<Record<string, [string, string[], string[]]>>>()

/** 日语解释（ja.wiktionary）。 */
export async function lookupJa(word: string): Promise<JaEntry | undefined> {
  const key = normalized(word)
  if (!key || key.length > 40) return undefined
  const bucket = dictionaryBucket(key)
  let request = jaBuckets.get(bucket)
  if (!request) {
    request = fetch(base() + 'ja-' + String(bucket).padStart(2, '0') + '.json').then(response => {
      if (!response.ok) throw new Error('日语解释暂时打不开。')
      return response.json() as Promise<Record<string, [string, string[], string[]]>>
    }).catch(error => { jaBuckets.delete(bucket); throw error })
    jaBuckets.set(bucket, request)
  }
  const row = (await request)[key]
  return row && { pos: row[0], definitions: row[1], examples: row[2] }
}

/** 合并各个来源，得到一个词的完整信息。 */
export async function lookupDetail(word: string, reading = ''): Promise<LookupDetail> {
  const [deck, jlpt, ja] = await Promise.all([
    lookupDeck(word).catch(() => undefined),
    lookupJlpt(word).catch(() => undefined),
    lookupJa(word).catch(() => undefined),
  ])
  const examples: { ja: string; zh: string }[] = []
  const example = deck?.example || jlpt?.example
  if (example) examples.push({ ja: example, zh: deck?.example ? deck.exampleMeaning : jlpt?.exampleMeaning ?? '' })
  for (const text of ja?.examples ?? []) if (!examples.some(item => item.ja === text)) examples.push({ ja: text, zh: '' })
  return {
    word,
    reading: reading || deck?.reading || jlpt?.reading || '',
    level: deck?.level || jlpt?.level || '',
    pos: deck?.pos || ja?.pos || '',
    meaning: jlpt?.meaning ?? '',
    meaningChecked: jlpt?.checked ?? true,
    note: deck ? deckNote(deck) : jlpt?.note ?? '',
    definitions: ja?.definitions ?? [],
    examples,
  }
}

/** 共用汉字的相关词：先 JLPT 词，再常用词。用于「词语关联」。 */
export async function relatedWords(word: string, limit = 10) {
  const chars = [...new Set([...word].filter(char => han.test(char)))]
  if (!chars.length) return []
  const data = await loadIndex()
  // 越接近越靠前：含整个词 > 共用汉字多 > JLPT 词 > 常用度（索引本身的顺序）。
  const found: { hit: Hit, rank: number[] }[] = []
  const seen = new Set([word])
  data.rows.forEach(([w, r, level], order) => {
    if (seen.has(w)) return
    const shared = chars.filter(char => w.includes(char)).length
    if (!shared) return
    seen.add(w)
    found.push({ hit: { word: w, reading: r, level: levelName(level), score: 0 }, rank: [w.includes(word) ? 0 : 1, -shared, level ? 0 : 1, order] })
  })
  found.sort((a, b) => {
    const i = a.rank.findIndex((value, k) => value !== b.rank[k])
    return i < 0 ? 0 : a.rank[i] - b.rank[i]
  })
  return found.slice(0, limit).map(item => item.hit)
}

/** 日语解释写进备注的一行。 */
export function definitionNote(definitions: string[]) {
  return definitions.length ? '日语解释：' + definitions.slice(0, 2).join(' / ') : ''
}
