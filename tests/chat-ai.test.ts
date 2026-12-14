import { describe, expect, it } from 'vitest'
import { draftPrompt, extractJson, matchByText, meaningPrompt, mergeFill, parseDraftReply, parseMeaningReply } from '../src/data/chat-ai'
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
    expect(meaningPrompt([{ text: 'ご査収', hint: 'please check' }])).toContain('1. ご査収（参考：please check）')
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
    expect(items).toEqual([{ text: '見直す', reading: '', meaning: '重新审视', kind: undefined, example: '', exampleMeaning: '', note: '', scenes: [] }])
    expect(invalid).toBe(2)
    expect(() => parseMeaningReply('{"items":[]}')).toThrow('没有可用的条目')
    expect(() => parseMeaningReply('{"foo":1}')).toThrow('格式不对')
  })

  it('按原文配对（不区分平假名片假名），合并时保留你写的意思和本地读音', () => {
    const find = matchByText([{ text: 'トリイソギ' }, { text: '見直す' }])
    expect(find(' とりいそぎ ')).toEqual({ text: 'トリイソギ' })
    expect(find('会議')).toBeUndefined()

    const value = { ...emptyForm(['s-old']), text: '見直す', reading: 'みなおす', meaning: '我写的', note: 'JLPT N2 · 动词' }
    const fill = { text: '見直す', reading: 'みなおす?', meaning: '重新审视', kind: 'word' as const, example: '計画を見直す。', exampleMeaning: '重新审视计划。', note: '工作中常用。', scenes: ['会议', '不存在'] }
    const scenes = [scene('s-meeting', '会议')]
    expect(mergeFill(value, fill, scenes, true)).toMatchObject({
      reading: 'みなおす', meaning: '我写的', example: '計画を見直す。', note: 'JLPT N2 · 动词\n工作中常用。', sceneIds: ['s-meeting'],
    })
    expect(mergeFill(value, fill, scenes, false).meaning).toBe('重新审视')
    expect(mergeFill(value, { ...fill, scenes: [] }, scenes, false).sceneIds).toEqual(['s-old'])
  })
})
