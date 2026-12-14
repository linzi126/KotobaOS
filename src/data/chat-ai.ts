// 手动借助 AI 聊天（免费的 Claude、ChatGPT、Kimi、豆包等网页或 App）补全：
// 应用生成提示词，用户自己复制过去、再把回复粘贴回来。应用本身不发出任何网络请求。
import { z } from 'zod'
import { cleanText, type FormValue } from './entries'
import type { EntryKind, Scene } from './schema'
import { normalized } from './search-keys'

export const chatLimit = 30

const text = z.preprocess(value => (typeof value === 'string' ? value : value == null ? '' : String(value)), z.string())
const kinds = ['word', 'phrase', 'sentence'] as const

const fillItem = z.object({
  text,
  reading: text.default(''),
  meaning: text.default(''),
  kind: z.enum(kinds).optional().catch(undefined),
  example: text.default(''),
  exampleMeaning: text.default(''),
  note: text.default(''),
  scenes: z.array(text).optional().catch([]).default([]),
})
export type ChatFill = z.infer<typeof fillItem>

const meaningItem = z.object({ text, meaning: text.default(''), reading: text.default('') })
export type ChatMeaning = z.infer<typeof meaningItem>

/** 收录确认卡用：一次最多 chatLimit 条。 */
export function draftPrompt(items: { text: string; context?: string }[], sceneNames: string[]) {
  const lines = items.slice(0, chatLimit).map((item, index) => `${index + 1}. ${item.text}${item.context ? `（原句：${item.context}）` : ''}`)
  return [
    '你是帮助在日本生活和工作的中文母语者整理日语表达的助手。请为下面每条日语表达补全学习卡片。',
    '',
    lines.join('\n'),
    '',
    sceneNames.length ? '可选场景：' + sceneNames.join('、') : '',
    '',
    '要求：',
    '- reading：全文的平假名读音；没有汉字时为空字符串',
    '- meaning：简洁自然的简体中文意思，多个义项用「；」分隔',
    '- kind：word（单词）、phrase（短语）或 sentence（句子）',
    '- example：一句在日本生活或工作场景中自然使用它的日语例句；本身是句子或给了原句时，直接用原句',
    '- exampleMeaning：例句的中文翻译',
    '- note：一两句中文用法提示（语气、礼貌程度、常见搭配或易错点）',
    '- scenes：从可选场景中挑 1–2 个最常用到的，原样写场景名；都不合适时为 []',
    '- text：原样抄写上面的日语，不要改动',
    '',
    '只回复一个 JSON 代码块，不要其他文字，格式如下：',
    '```json',
    '{"items":[{"text":"","reading":"","meaning":"","kind":"word","example":"","exampleMeaning":"","note":"","scenes":[]}]}',
    '```',
  ].filter((line, index, all) => line || all[index - 1]).join('\n')
}

/** 批量补中文意思用。 */
export function meaningPrompt(items: { text: string; hint?: string }[]) {
  const lines = items.slice(0, chatLimit).map((item, index) => `${index + 1}. ${item.text}${item.hint ? `（参考：${item.hint}）` : ''}`)
  return [
    '请为下面每条日语表达给出简洁自然的简体中文意思（多个义项用「；」分隔）和平假名读音（没有汉字时读音为空字符串）。text 原样抄写日语，不要改动。',
    '',
    lines.join('\n'),
    '',
    '只回复一个 JSON 代码块，不要其他文字，格式如下：',
    '```json',
    '{"items":[{"text":"","meaning":"","reading":""}]}',
    '```',
  ].join('\n')
}

/** 从 AI 回复里取出 JSON：支持代码块、前后多余文字、直接给数组。 */
export function extractJson(reply: string): unknown {
  const value = reply.trim()
  if (!value) throw new Error('请先粘贴 AI 的回复。')
  const fenced = value.match(/```(?:json)?\s*([\s\S]*?)```/iu)
  const body = fenced ? fenced[1] : value
  const starts = [body.indexOf('{'), body.indexOf('[')].filter(index => index >= 0)
  if (!starts.length) throw new Error('回复里没有找到 JSON，请让 AI「只回复 JSON 代码块」后再复制。')
  const start = Math.min(...starts)
  const end = Math.max(body.lastIndexOf('}'), body.lastIndexOf(']'))
  try {
    return JSON.parse(body.slice(start, end + 1))
  } catch {
    throw new Error('回复里的 JSON 不完整或格式有误，请把 AI 的整段回复复制过来，或让它重新输出。')
  }
}

function itemsOf(data: unknown): unknown[] {
  if (Array.isArray(data)) return data
  if (data && typeof data === 'object' && Array.isArray((data as { items?: unknown }).items)) return (data as { items: unknown[] }).items
  throw new Error('回复格式不对：需要 {"items":[…]}。')
}

function parseItems<T extends { text: string }>(reply: string, schema: z.ZodType<T>) {
  const result: T[] = []
  let invalid = 0
  for (const raw of itemsOf(extractJson(reply))) {
    const parsed = schema.safeParse(raw)
    if (parsed.success && cleanText(parsed.data.text)) result.push(parsed.data)
    else invalid++
  }
  if (!result.length) throw new Error('回复里没有可用的条目。')
  return { items: result, invalid }
}

export function parseDraftReply(reply: string) { return parseItems(reply, fillItem as z.ZodType<ChatFill>) }
export function parseMeaningReply(reply: string) { return parseItems(reply, meaningItem as z.ZodType<ChatMeaning>) }

/** 按日语原文（不区分平假名片假名、空格）配对。 */
export function matchByText<T extends { text: string }>(items: T[]) {
  const map = new Map<string, T>()
  for (const item of items) {
    const key = normalized(cleanText(item.text))
    if (!map.has(key)) map.set(key, item)
  }
  return (value: string) => map.get(normalized(cleanText(value)))
}

/** 把 AI 回复合进确认卡：你自己输入的中文意思保留；读音以本地词典为准（句子除外）；JLPT 等备注保留。 */
export function mergeFill(value: FormValue, fill: ChatFill, scenes: Scene[], keepMeaning: boolean): FormValue {
  const next: FormValue = { ...value, sceneIds: [...value.sceneIds] }
  const kind: EntryKind = fill.kind ?? value.kind
  next.kind = kind
  if (fill.reading.trim() && (!next.reading || kind === 'sentence')) next.reading = fill.reading.trim()
  if (fill.meaning.trim() && !keepMeaning) next.meaning = fill.meaning.trim()
  if (fill.example.trim()) { next.example = fill.example.trim(); next.exampleMeaning = fill.exampleMeaning.trim() }
  const note = fill.note.trim()
  if (note && !next.note.includes(note)) next.note = [next.note, note].filter(Boolean).join('\n')
  const picked = scenes.filter(scene => fill.scenes.includes(scene.name)).map(scene => scene.id).slice(0, 2)
  if (picked.length) next.sceneIds = picked
  return next
}
