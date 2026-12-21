import { describe, expect, it } from 'vitest'
import { draftPrompt, extractJson, fillNote, mainExample, matchByText, mergeFill, noteLines, parseDraftReply } from '../src/data/chat-ai'
import { emptyForm } from '../src/data/entries'
import type { Scene } from '../src/data/schema'

const scene = (id: string, name: string): Scene => ({ id, name, icon: '', group: '职场', order: 0, note: '', createdAt: '', updatedAt: '' })

describe('AI 聊天补全', () => {
  it('提示词列出每条日语、可选场景和 JSON 格式，最多 30 条', () => {
    const prompt = draftPrompt([{ text: '見直す' }, { text: '取り急ぎ', context: '取り急ぎご連絡まで。' }], ['会议', '邮件・文书'])
    expect(prompt).toContain('1. 見直す')
    expect(prompt).toContain('2. 取り急ぎ（原句：取り急ぎご連絡まで。）')
    expect(prompt).toContain('可选场景：会议、邮件・文书')
    expect(prompt).toContain('{"items":[')
    expect(draftPrompt(Array.from({ length: 40 }, (_, i) => ({ text: '語' + i })), [])).not.toContain('31. ')
    for (const field of ['pos', 'jlpt', 'jlptPoint', 'examples', 'sceneLine', '不要写英文']) expect(prompt).toContain(field)
  })

  it('能从代码块、前后带说明文字或直接数组的回复中取出 JSON', () => {
    expect(extractJson('好的：\n```json\n{"items":[{"text":"a"}]}\n```\n希望有帮助')).toEqual({ items: [{ text: 'a' }] })
    expect(extractJson('结果 [{"text":"a"}] 完')).toEqual([{ text: 'a' }])
    expect(() => extractJson('')).toThrow('请先粘贴')
    expect(() => extractJson('没有 JSON')).toThrow('没有找到 JSON')
    expect(() => extractJson('{"items":[{"text":')).toThrow('不完整')
  })

  it('缺字段补空，类型不对的忽略；没有可用条目时报错', () => {
    const { items, invalid } = parseDraftReply('{"items":[{"text":"見直す","meaning":"重新审视","kind":"verb","scenes":"会议"},{"meaning":"无原文"},{"text":"  "}]}')
    expect(items).toEqual([{ text: '見直す', reading: '', meaning: '重新审视', kind: undefined, example: '', exampleMeaning: '', note: '', pos: '', jlpt: '', jlptPoint: '', examples: [], scenes: [] }])
    expect(invalid).toBe(2)
    expect(() => parseDraftReply('{"items":[]}')).toThrow('没有可用的条目')
    expect(() => parseDraftReply('{"foo":1}')).toThrow('格式不对')
  })

  it('按原文配对（不区分平假名片假名），合并时保留你写的意思和本地读音', () => {
    const find = matchByText([{ text: 'トリイソギ' }, { text: '見直す' }])
    expect(find(' とりいそぎ ')).toEqual({ text: 'トリイソギ' })
    expect(find('会議')).toBeUndefined()

    const value = { ...emptyForm(['s-old']), text: '見直す', reading: 'みなおす', meaning: '我写的', note: 'JLPT N2 · 动词' }
    const fill = { text: '見直す', reading: 'みなおす?', meaning: '重新审视', kind: 'word' as const, example: '計画を見直す。', exampleMeaning: '重新审视计划。', note: '工作中常用。', pos: '', jlpt: '', jlptPoint: '', examples: [], scenes: ['会议', '不存在'] }
    const scenes = [scene('s-meeting', '会议')]
    expect(mergeFill(value, fill, scenes, true)).toMatchObject({
      reading: 'みなおす', meaning: '我写的', example: '計画を見直す。', note: 'JLPT N2 · 动词\n工作中常用。', sceneIds: ['s-meeting'],
    })
    expect(mergeFill(value, fill, scenes, false).meaning).toBe('重新审视')
    expect(mergeFill(value, { ...fill, scenes: [] }, scenes, false).sceneIds).toEqual(['s-old'])
  })

  it('词性、JLPT 考点、用法和更多例句整理进备注；没有 example 时用 examples 的第一句', () => {
    const [fill] = parseDraftReply(JSON.stringify({ items: [{
      text: '見直す', meaning: '重新审视', pos: '他动词·五段', jlpt: 'n2', jlptPoint: '与「見直る」的自他区别',
      note: '多用于计划、方案。', example: '', examples: [{ ja: '計画を見直す。', zh: '重新审视计划。' }, { ja: '彼を見直した。', zh: '对他刮目相看。' }, { foo: 1 }],
    }] })).items
    expect(mainExample(fill)).toEqual({ ja: '計画を見直す。', zh: '重新审视计划。' })
    expect(fillNote(fill, '計画を見直す。')).toBe('词性：他动词·五段\nJLPT N2 · 考点：与「見直る」的自他区别\n多用于计划、方案。\n例：彼を見直した。（对他刮目相看。）')
    const merged = mergeFill({ ...emptyForm(), text: '見直す', note: 'JLPT N2 · 动词' }, fill, [], false)
    expect(merged).toMatchObject({ example: '計画を見直す。', exampleMeaning: '重新审视计划。' })
    expect(merged.note.split('\n')[0]).toBe('JLPT N2 · 动词')
    expect(merged.note).toContain('例：彼を見直した。')
    // 场景句是以后写文章的素材，写进备注的一行，可以再读出来。
    const note = fillNote({ ...fill, sceneLine: { ja: 'この見積もり、もう一度見直してもらえますか。', zh: '这份报价能再看一遍吗？' } }, '計画を見直す。')
    expect(note.split('\n').at(-1)).toBe('场景句：この見積もり、もう一度見直してもらえますか。（这份报价能再看一遍吗？）')
    expect(noteLines(note, '场景句')).toEqual([{ ja: 'この見積もり、もう一度見直してもらえますか。', zh: '这份报价能再看一遍吗？' }])
    // 再填一次不会重复追加。
    expect(mergeFill(merged, fill, [], false).note).toBe(merged.note)
  })
})
