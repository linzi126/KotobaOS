// 离线词典查询：输入时模糊搜索（写法、读音、中文意思），详情合并 JLPT 词库、JLPT 中文词典、
// 维基词典（日语解释、中文意思）和日本語 WordNet。数据见 public/lookup/NOTICE.txt 和 docs/DICTIONARY.md。
// 数据文件随网页发布，用到时下载并缓存；查询全部在本机完成。
import { deckNote, jlptLevels, loadLevel, lookupDeck, type DeckWord } from './jlpt-deck'
import { lookupJlpt } from './jlpt'
import { normalized } from './search-keys'

/** [写法, 读音, 级别 5..1（N5..N1，0 未知）, 标记（c = 常用）] */
export type IndexRow = [word: string, reading: string, level: number, flag: string]
export type Hit = { word: string; reading: string; level: string; meaning?: string; score: number }
/** 一个词的解释：日语解释（w = 维基词典，n = 日本語 WordNet）、中文意思（中文维基词典）和例句。 */
export type WordEntry = {
  pos: string; definitions: string[]; examples: string[]; source: '' | 'w' | 'n'
  zh: string[]; zhExamples: { ja: string; zh: string }[]
}
export type LookupDetail = {
  word: string; reading: string; level: string; pos: string
  meaning: string; meaningChecked: boolean; meaningSource: string; note: string
  zh: string[]
  definitions: string[]; definitionSource: '' | 'w' | 'n'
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

/** 和 scripts/build-lookup.py 的 bucket() 相同。 */
export function bucketOf(key: string, buckets: number) {
  let hash = 0
  for (const char of key) hash = (Math.imul(hash, 31) + char.codePointAt(0)!) >>> 0
  return hash % buckets
}

const files = new Map<string, Promise<unknown>>()
function loadFile<T>(name: string): Promise<T> {
  let request = files.get(name)
  if (!request) {
    request = fetch(base() + name).then(response => {
      if (!response.ok) throw new Error('词典数据暂时打不开，请检查网络后重试。')
      return response.json()
    }).catch(error => { files.delete(name); throw error })
    files.set(name, request)
  }
  return request as Promise<T>
}

type FullRow = [word: string, reading?: string]
/** 完整词表（JMdict 其余写法）：只找完全一致（0 分）和开头一致（1 分）。 */
export function searchFull(rows: FullRow[], key: string, limit = 20): Hit[] {
  const hits: Hit[] = []
  for (const score of [0, 1]) {
    for (const [word, reading = ''] of rows) {
      if (hits.length >= limit) break
      const w = normalized(word)
      const r = normalized(reading)
      const exact = w === key || r === key
      const prefix = w.startsWith(key) || (r !== '' && r.startsWith(key))
      if (score === 0 ? exact : prefix && !exact) hits.push({ word, reading, level: '', score })
    }
  }
  return hits
}

/** 汉字（一个或连着几个）可能的读法。 */
export type KanjiReadings = Map<string, Set<string>>
/** 从词表里收集 text 用到的汉字怎么读，去掉送假名：言える（いえる）→ 言＝い。 */
export function collectReadings(rows: Iterable<readonly [word: string, reading?: string, ...rest: unknown[]]>, text: string): KanjiReadings {
  const found: KanjiReadings = new Map()
  for (const [word, reading = ''] of rows) {
    const run = /^\p{Script=Han}+/u.exec(word)?.[0]
    if (!run || !text.includes(run)) continue
    const ending = normalized(word.slice(run.length))
    const sound = normalized(reading)
    if (han.test(ending) || !sound.endsWith(ending) || sound.length <= ending.length) continue
    const list = found.get(run) ?? new Set()
    found.set(run, list.add(sound.slice(0, sound.length - ending.length)))
  }
  return found
}
const voicing: Record<string, string> = Object.fromEntries([...'かきくけこさしすせそたちつてと'].map(char => [char, String.fromCharCode(char.charCodeAt(0) + 1)]))
/** 读音表里一个汉字的各种读法：训读可带上部分送假名（う.つ → う、うつ、うち），加上词里的浊音和促音变化（がく → がっ）。 */
export function expandReadings(list: string) {
  const sounds = new Set<string>()
  for (const item of list.split(' ').filter(Boolean)) {
    const [stem = '', ending = ''] = normalized(item).split('.')
    for (let i = 0; i <= ending.length; i++) sounds.add(stem + ending.slice(0, i))
    const masu = 'いきしちにひみりぎび'['うくすつぬふむるぐぶ'.indexOf(ending.at(-1) ?? '-')]
    if (masu) sounds.add(stem + ending.slice(0, -1) + masu)
  }
  for (const sound of [...sounds]) if (sound.length > 1 && /[くつちき]$/u.test(sound)) sounds.add(sound.slice(0, -1) + 'っ')
  for (const sound of [...sounds]) {
    const first = sound[0]!
    if (voicing[first]) sounds.add(voicing[first] + sound.slice(1))
    if ('はひふへほ'.includes(first)) for (const step of [1, 2]) sounds.add(String.fromCharCode(first.charCodeAt(0) + step) + sound.slice(1))
  }
  return sounds
}
/** text 里的汉字怎么读：汉字读音表加常用词表；表里没有的生僻字才查完整词表（要多下载几百 KB）。 */
export async function kanjiReadings(text: string): Promise<KanjiReadings> {
  const chars = [...new Set([...text].filter(char => han.test(char)))]
  const table = await loadFile<Record<string, string>>('kanji.json').catch(() => undefined)
  const buckets = new Set(table ? chars.filter(char => !table[char]).map(char => bucketOf(char, 64)) : [])
  const parts = await Promise.all([
    loadIndex().then(data => data.rows.map(([word, reading]): FullRow => [word, reading])).catch(() => [] as FullRow[]),
    ...[...buckets].map(id => loadFile<FullRow[]>('full-' + String(id).padStart(2, '0') + '.json').catch(() => [] as FullRow[])),
  ])
  return mergeReadings(table ?? {}, collectReadings(parts.flat(), text), chars)
}
export function mergeReadings(table: Record<string, string>, found: KanjiReadings, chars: string[]) {
  for (const char of chars) if (table[char]) found.set(char, new Set([...found.get(char) ?? [], ...expandReadings(table[char])]))
  return found
}

let deckWords: Promise<DeckWord[]> | undefined
export function allDeckWords() {
  deckWords ??= Promise.all(jlptLevels.map(loadLevel)).then(levels => levels.flat()).catch(error => { deckWords = undefined; throw error })
  return deckWords
}

/** 先查常用词表；不够时再查完整词表里同一个开头的词（完全一致的排在常用词的开头一致之前）。 */
export async function searchWords(query: string, limit = 20) {
  const [data, deck] = await Promise.all([loadIndex(), allDeckWords().catch(() => [] as DeckWord[])])
  const hits = searchPrepared(data, query, han.test(query) || !kana.test(query) ? deck : [], limit)
  const key = normalized(query.trim())
  if (!key || hits.length >= limit || !(kana.test(key) || han.test(key))) return hits
  const rows = await loadFile<FullRow[]>('full-' + String(bucketOf(key.slice(0, 1), 64)).padStart(2, '0') + '.json').catch(() => [] as FullRow[])
  const seen = new Set(hits.map(hit => hit.word + '|' + hit.reading))
  const more = searchFull(rows, key, limit).filter(hit => !seen.has(hit.word + '|' + hit.reading))
  return [...hits, ...more].sort((a, b) => a.score - b.score).slice(0, limit)
}

type WordRow = [pos: string, definitions: string[], examples: string[], source: '' | 'w' | 'n', zh: string[], zhExamples: [string, string][]]

/** 一个词的日语解释和中文意思。 */
export async function lookupWord(word: string): Promise<WordEntry | undefined> {
  const key = normalized(word)
  if (!key || key.length > 40) return undefined
  const data = await loadFile<Record<string, WordRow>>('word-' + String(bucketOf(key, 256)).padStart(3, '0') + '.json')
  const row = data[key]
  return row && {
    pos: row[0], definitions: row[1], examples: row[2], source: row[3],
    zh: row[4], zhExamples: row[5].map(([ja, zh]) => ({ ja, zh })),
  }
}

/** 维基词典的中文意思写进「中文意思」时用：最多三个义项。 */
export function zhMeaning(zh: string[]) { return zh.slice(0, 3).join('；') }

/** 合并各个来源，得到一个词的完整信息。 */
export async function lookupDetail(word: string, reading = ''): Promise<LookupDetail> {
  const [deck, jlpt, entry] = await Promise.all([
    lookupDeck(word).catch(() => undefined),
    lookupJlpt(word).catch(() => undefined),
    lookupWord(word).catch(() => undefined),
  ])
  const examples: { ja: string; zh: string }[] = []
  const add = (ja: string, zh: string) => { if (ja && !examples.some(item => item.ja === ja)) examples.push({ ja, zh }) }
  const example = deck?.example || jlpt?.example
  if (example) add(example, deck?.example ? deck.exampleMeaning : jlpt?.exampleMeaning ?? '')
  for (const item of entry?.zhExamples ?? []) add(item.ja, item.zh)
  for (const text of entry?.examples ?? []) add(text, '')
  // JLPT 词典核对过的中文最可靠；自动匹配的不如维基词典的人工释义。
  const zh = entry?.zh ?? []
  const useWiki = Boolean(zh.length) && (!jlpt?.meaning || !jlpt.checked)
  return {
    word,
    // JLPT 词库里外来词的「读音」是英文原词，不当读音显示。
    reading: [reading, deck?.reading, jlpt?.reading].find(item => item && kana.test(item)) ?? '',
    level: deck?.level || jlpt?.level || '',
    pos: deck?.pos || entry?.pos || '',
    meaning: useWiki ? zhMeaning(zh) : jlpt?.meaning ?? '',
    meaningChecked: useWiki || (jlpt?.checked ?? true),
    meaningSource: useWiki ? '中文维基词典' : jlpt?.meaning ? (deck ? 'JLPT 词库' : 'JLPT 词典') : '',
    note: deck ? deckNote(deck) : jlpt?.note ?? '',
    zh,
    definitions: entry?.definitions ?? [],
    definitionSource: entry?.source ?? '',
    examples: examples.slice(0, 4),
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
