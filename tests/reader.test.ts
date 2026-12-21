import { readFile } from 'node:fs/promises'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { formIn, markWords, passagesFor, pickPassages } from '../src/data/reader'

const entry = (text: string, more = {}) => ({ id: text, text, reading: '', kind: 'word' as const, example: '', exampleMeaning: '', meaning: '', note: '', ...more })

describe('场景读物', () => {
  beforeEach(() => vi.stubGlobal('fetch', async (url: string) => new Response(await readFile('public/' + url.replace(/^\//u, '')))))
  afterEach(() => vi.unstubAllGlobals())

  it('识别原样和变形', () => {
    expect(formIn('計画を見直した。', '見直す')).toBe('見直')
    expect(formIn('会議がある。', '会議')).toBe('会議')
    expect(formIn('会議がある。', '予約')).toBe('')
    expect(formIn('映画を見た。', '見る')).toBe('見')
    expect(formIn('意見がある。', '見る')).toBe('')
    expect(formIn('子供がはしゃいでいる。', 'はしゃぐ')).toBe('はしゃ')
  })
  it('去掉不含该词、没有假名和重复的候选，完整句子优先', () => {
    const make = (ja: string) => ({ ja, zh: '', source: 'x' })
    expect(pickPassages('確認', ['名·他サ 确认，证实。', '予約を確認する', 'ご確認ください。', 'ご確認ください。', '資料を見る。'].map(make), 3).map(item => item.ja))
      .toEqual(['ご確認ください。', '予約を確認する'])
  })
  it('词条例句在前，再用随应用发布的真实词典补充', async () => {
    const result = await passagesFor(entry('確認', { example: '内容を確認いたします。', exampleMeaning: '我确认一下内容。' }))
    expect(result[0]).toEqual({ ja: '内容を確認いたします。', zh: '我确认一下内容。', source: '词条例句' })
    expect(result[1]).toMatchObject({ ja: 'ご確認ください。', source: 'Tatoeba' })
  })
  it('お会計 用「会計」里写作 お会計 的例句；查不到时为空，不编造', async () => {
    expect((await passagesFor(entry('お会計')))[0]?.ja).toBe('お会計お願いします。')
    expect(await passagesFor(entry('縁起物'))).toEqual([])
  })
  it('AI 补全的场景句和备注里的例句也进读物，并标明来源', async () => {
    const result = await passagesFor(entry('縁起物', { note: '名词\n例：縁起物を飾る。（摆放吉祥物。）\n場景：x\n场景句：これ、縁起物だから部長へのお土産にしよう。（这是吉祥物，带给部长吧。）' }))
    expect(result).toEqual([
      { ja: 'これ、縁起物だから部長へのお土産にしよう。', zh: '这是吉祥物，带给部长吧。', source: 'AI 补全的场景句' },
      { ja: '縁起物を飾る。', zh: '摆放吉祥物。', source: '词条备注' },
    ])
  })
  it('读音不同的词不用 JLPT 例句；句子直接收入', async () => {
    expect((await passagesFor(entry('予約', { reading: 'ちがう' }))).every(item => item.source === '维基词典')).toBe(true)
    expect(await passagesFor(entry('お願いします。', { kind: 'sentence', meaning: '拜托了。' }))).toEqual([{ ja: 'お願いします。', zh: '拜托了。', source: '收录的句子' }])
  })
  it('标出句子里其他收录过的表达，拼回去不丢字', () => {
    const sentence = '会議の資料を見直した。'
    const parts = markWords(sentence, entry('見直す'), [entry('会議'), entry('資料'), entry('の')])
    expect(parts.map(part => part.text).join('')).toBe(sentence)
    expect(parts.filter(part => part.entryId).map(part => part.entryId)).toEqual(['会議', '資料', '見直す'])
  })
})
