import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { breakdown, breakdownIndex, shortMeaning } from '../src/data/breakdown'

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
