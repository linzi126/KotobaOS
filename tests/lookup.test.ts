import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { dictionaryBucket } from '../src/data/dictionary'
import type { DeckWord } from '../src/data/jlpt-deck'
import { definitionNote, prepareIndex, searchPrepared, type IndexRow } from '../src/data/lookup'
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

  it('索引和日语解释数据：片假名保留原写法，分桶与查询规则一致', async () => {
    const rows: IndexRow[] = JSON.parse(await readFile('public/lookup/index.json', 'utf8'))
    expect(rows.length).toBeGreaterThan(20_000)
    expect(rows.some(row => row[0] === 'コンピューター')).toBe(true)
    expect(rows.find(row => row[0] === '会計')).toEqual(['会計', 'かいけい', 3, 'c'])
    const key = normalized('会計')
    const bucket = JSON.parse(await readFile('public/lookup/ja-' + String(dictionaryBucket(key)).padStart(2, '0') + '.json', 'utf8'))
    expect(bucket[key][0]).toBe('名词')
    expect(bucket[key][1][0]).toContain('支払う')
    expect(definitionNote(bucket[key][1])).toMatch(/^日语解释：.+ \/ .+/)
  })
})
