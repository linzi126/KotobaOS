import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { breakdown, breakdownIndex, shortMeaning } from '../src/data/breakdown'
import { pictureFor } from '../src/data/pictures'
import words from '../src/data/pictures.json'

const word = (text: string) => pictureFor({ text, kind: 'word' })
const sentence = (text: string) => pictureFor({ text, kind: 'sentence' })

describe('插图', () => {
  test('词表里的图都随应用发布', () => {
    expect([...new Set(Object.values(words))].filter(name => !existsSync('public/pictures/' + name + '.webp'))).toEqual([])
  })
  test('する 动词、お 开头的写法用同一张图', () => {
    expect(word('予約する')).toBe(word('予約'))
    expect(word('お弁当')).toBe(word('弁当'))
    expect(word('予約')).toBeTruthy()
  })
  test('句子配里面的词的图，先看内容再看客气话', () => {
    expect(sentence('お会計お願いします')).toBe(word('会計'))
    expect(sentence('電車が遅れています')).toBe(word('電車'))
  })
  test('对不上就没有图，不猜', () => {
    expect(word('失礼')).toBeUndefined()
    expect(word('大人しい')).toBeUndefined()
    expect(sentence('大人しい人ですね')).not.toBe(word('大人'))
  })
})

describe('拆开看', () => {
  const index = breakdownIndex(['n5', 'n4', 'n3', 'n2', 'n1'].flatMap(level =>
    (JSON.parse(readFileSync(`public/jlpt-deck/${level}.json`, 'utf8')) as string[][]).map(row => ({ text: row[1]!, reading: row[2]!, meaning: row[4]! }))))
  const texts = (value: string) => breakdown(value, index).map(item => item.text)
  test('变形还原成词典里的写法', () => {
    expect(texts('恐れ入りますが、少々お待ちいただけますでしょうか')).toEqual(['恐れ入る', '少々', '待つ'])
    expect(texts('電車が遅れています')).toEqual(['電車', '遅れる'])
  })
  test('连在一起的汉字词分开，查不到的不列', () => {
    expect(texts('仕様変更の影響範囲を確認しておきます')).toEqual(['仕様', '変更', '影響', '範囲', '確認'])
    expect(texts('ＸＹＺ')).toEqual([])
  })
  test('意思只留前两个', () => { expect(shortMeaning('（多用于店里）会计；结账，付款')).toBe('会计；结账') })
})
