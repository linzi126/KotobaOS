import { describe, expect, it } from 'vitest'
import { kanaAt, kanaOf, kanaRows, kanaSections } from '../src/data/kana-index'
import type { Entry } from '../src/data/schema'

const word = (text: string, reading = '') => ({ text, reading }) as Entry

describe('五十音索引', () => {
  it('按读音归段：清浊音、小假名、片假名归到一起，没有读音的汉字和字母归到其他', () => {
    const cases: [string, string, string][] = [
      ['会計', 'かいけい', 'か'], ['学校', 'がっこう', 'か'], ['ビール', '', 'ひ'], ['ピザ', '', 'ひ'], ['ヴァイオリン', '', 'う'], ['ﾒﾆｭｰ', '', 'め'],
      ['〜てください', '', 'て'], ['（お）会計', '（お）かいけい', 'お'], ['ん？', '', 'ん'], ['ゃ', '', 'や'], ['予約', '', '#'], ['IT', '', '#'], ['24時間', '', '#'], ['', '', '#'],
    ]
    for (const [text, reading, kana] of cases) expect([text, kanaOf(word(text, reading))]).toEqual([text, kana])
  })

  it('段按五十音排，段内按读音排，一条都不少', () => {
    const list = [word('予約'), word('わたし'), word('学校', 'がっこう'), word('会計', 'かいけい'), word('朝', 'あさ'), word('カード'), word('いぬ')]
    const sections = kanaSections(list)
    expect(sections.map(section => section.kana)).toEqual(['あ', 'い', 'か', 'わ', '#'])
    expect(sections[2]!.items.map(entry => entry.text)).toEqual(['カード', '会計', '学校'])
    expect(sections.flatMap(section => section.items)).toHaveLength(list.length)
  })

  it('单击跳到行首，滑动时细分到假名，没有词的行跳到最近的', () => {
    const at = (label: string, offset = 0.5) => (kanaRows.findIndex(row => row.label === label) + offset) / kanaRows.length
    const available = ['あ', 'い', 'か', 'く', 'こ', 'は']
    expect(kanaAt(at('か', 0.9), available)).toBe('か')
    expect([0.1, 0.5, 0.9].map(offset => kanaAt(at('か', offset), available, true))).toEqual(['か', 'く', 'こ'])
    expect(kanaAt(at('さ'), available)).toBe('は')
    expect(kanaAt(at('ら'), available)).toBe('は')
    expect(kanaAt(-3, available, true)).toBe('あ')
    expect(kanaAt(9, [...available, '#'], true)).toBe('#')
    expect(kanaAt(0.5, [])).toBeUndefined()
  })
})
