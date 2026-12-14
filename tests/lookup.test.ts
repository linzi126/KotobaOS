import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import type { DeckWord } from '../src/data/jlpt-deck'
import { bucketOf, definitionNote, prepareIndex, searchFull, searchPrepared, type IndexRow } from '../src/data/lookup'
import { normalized } from '../src/data/search-keys'

const deckWord = (text: string, meaning: string): DeckWord => ({
  id: text, level: 'N3', text, reading: '', pos: '名', meaning, example: '', exampleMeaning: '', freq: 1, katakana: false, onomatopoeia: false,
})

describe('词典查询', () => {
  const data = prepareIndex([
    ['会社', 'かいしゃ', 5, 'c'], ['会計', 'かいけい', 3, 'c'], ['社会', 'しゃかい', 4, 'c'], ['会計士', 'かいけいし', 0, 'c'], ['コンピューター', '', 4, 'c'],
  ] satisfies IndexRow[])

  it('完全一致优先，然后是开头一致、包含；读音和片假名都能查', () => {
    expect(searchPrepared(data, '会計').map(hit => hit.word)).toEqual(['会計', '会計士'])
    expect(searchPrepared(data, '会').map(hit => hit.word)).toEqual(['会社', '会計', '会計士'])
    expect(searchPrepared(data, 'かいけ').map(hit => hit.word)).toEqual(['会計', '会計士'])
    expect(searchPrepared(data, 'こんぴゅ').map(hit => hit.word)).toEqual(['コンピューター'])
    expect(searchPrepared(data, '社会')[0]).toMatchObject({ word: '社会', level: 'N4', score: 0 })
    expect(searchPrepared(data, '  ')).toEqual([])
  })

  it('可以用中文反查，义项完全一致的排前面', () => {
    const deck = [deckWord('勘定', '计算；结账'), deckWord('会計', '会计；结账（付款）'), deckWord('払う', '付钱，支付')]
    const hits = searchPrepared(data, '结账', deck)
    expect(hits.map(hit => hit.word)).toEqual(['勘定', '会計'])
    expect(hits[0]).toMatchObject({ meaning: '计算；结账', score: 3 })
  })

  it('完整词表：只找完全一致和开头一致，读音也算', () => {
    const rows: [string, string?][] = [['杞憂', 'きゆう'], ['杞憂する'], ['キュウリ'], ['旧友', 'きゅうゆう']]
    expect(searchFull(rows, '杞憂').map(hit => [hit.word, hit.score])).toEqual([['杞憂', 0], ['杞憂する', 1]])
    expect(searchFull(rows, normalized('きゆう')).map(hit => hit.word)).toEqual(['杞憂'])
    expect(searchFull(rows, normalized('キュ')).map(hit => hit.word)).toEqual(['キュウリ', '旧友'])
    expect(searchFull(rows, '憂')).toEqual([])
  })

  it('分桶和生成脚本一致（31 进制哈希）', () => {
    expect(bucketOf('a', 256)).toBe(97)
    expect(bucketOf('ab', 256)).toBe((97 * 31 + 98) % 256)
    expect(bucketOf('会計', 256)).toBe(((0x4f1a * 31 + 0x8a08) >>> 0) % 256)
  })

  it('索引和解释数据：片假名保留原写法，分桶与查询规则一致', async () => {
    const rows: IndexRow[] = JSON.parse(await readFile('public/lookup/index.json', 'utf8'))
    expect(rows.length).toBeGreaterThan(20_000)
    expect(rows.some(row => row[0] === 'コンピューター')).toBe(true)
    expect(rows.find(row => row[0] === '会計')).toEqual(['会計', 'かいけい', 3, 'c'])
    const key = normalized('会計')
    const word = async (text: string) => {
      const k = normalized(text)
      return JSON.parse(await readFile('public/lookup/word-' + String(bucketOf(k, 256)).padStart(3, '0') + '.json', 'utf8'))[k]
    }
    // [词性, 日语解释, 日语例句, 来源, 中文意思, 中文例句]
    const [pos, defs, , source, zh] = await word('会計')
    expect(pos).toBe('名词')
    expect(defs[0]).toContain('支払う')
    expect(source).toBe('w')
    expect(zh.join()).toContain('算账')
    expect(definitionNote(defs)).toMatch(/^日语解释：.+ \/ .+/)
    // 繁体已转成简体；例句带中文翻译。
    const [, , , , badZh, examples] = await word('不味い')
    expect(badZh).toContain('为难的、不好办的')
    expect(examples[0]).toEqual(['まずい絵', '拙劣的画'])
    // 维基词典没有的，用日本語 WordNet。
    expect((await word('コンピューター'))[3]).toBe('n')
    // 完整词表：不常用的词也在，按开头的字分桶。
    const full: [string, string?][] = JSON.parse(await readFile('public/lookup/full-' + String(bucketOf(normalized('杞'), 64)).padStart(2, '0') + '.json', 'utf8'))
    expect(full).toContainEqual(['杞憂', 'きゆう'])
  })
})
