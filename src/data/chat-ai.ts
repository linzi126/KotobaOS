// 手动借助 AI 聊天（免费的 Claude、ChatGPT、Kimi、豆包等网页或 App）补全：
// 应用生成提示词，用户自己复制过去、再把回复粘贴回来。应用本身不发出任何网络请求。
import { z } from 'zod'
import { appendLines, cleanText, type FormValue } from './entries'
import type { EntryKind, Scene } from './schema'
import { normalized } from './search-keys'

export const chatLimit = 30

const text = z.preprocess(value => (typeof value === 'string' ? value : value == null ? '' : String(value)), z.string())
const kinds = ['word', 'phrase', 'sentence'] as const

const fillItem = z.object({
  text: z.string().trim().min(1).max(500),
  reading: text.default(''),
  meaning: text.default(''),
  kind: z.enum(kinds).optional().catch(undefined),
  example: text.default(''),
  exampleMeaning: text.default(''),
  note: text.default(''),
  pos: text.default(''),
  jlpt: text.default(''),
  jlptPoint: text.default(''),
  examples: z.array(z.object({ ja: text.default(''), zh: text.default('') }).catch({ ja: '', zh: '' })).optional().catch([]).default([]),
  sceneLine: z.object({ ja: text.default(''), zh: text.default('') }).optional().catch(undefined),
  scenes: z.array(text).optional().catch([]).default([]),
})
export type ChatFill = z.infer<typeof fillItem>

/** 收录预览卡用：一次最多 chatLimit 条。 */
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
    '- text：原样抄写上面的日语，不要改动',
    '- reading：全文的平假名读音；没有汉字时为空字符串',
    '- meaning：简洁自然的简体中文意思，多个义项用「；」分隔；不要写英文',
    '- kind：word（单词）、phrase（短语）或 sentence（句子）',
    '- pos：词性，用中文写，例如：名词、サ变动词、他动词·五段、自动词·一段、い形容词、な形容词、副词、接续词、惯用语、敬语表达；句子写「句子」',
    '- jlpt：对应的 JLPT 级别（N5–N1）；不在 JLPT 范围内为空字符串',
    '- jlptPoint：如果是 JLPT 常考点，用一句中文说明考什么（如 易混词、固定搭配、语法接续、敬语用法）；不是考点为空字符串',
    '- example：一句在日本生活或工作中最常用的日语例句；本身是句子或给了原句时，直接用原句',
    '- exampleMeaning：例句的中文翻译',
    '- examples：再给 2 句不同场合的日常常用例句，每句含 ja（日语）和 zh（中文）；本身是句子时可为 []',
    '- sceneLine：以后写场景文章的素材。在最常用到的那个场景里，日本人实际会说或会写的一句话，含 ja 和 zh；和上面的例句不同，单独看也能明白是在做什么；人名用田中、佐藤这类常见姓，不写真实公司和人物；想不出自然的就留空',
    '- note：一两句中文用法提示（语气、礼貌程度、常见搭配、近义词区别或易错点）',
    '- scenes：从可选场景中挑 1–2 个最常用到的，原样写场景名；都不合适时为 []',
    '',
    '只回复一个 JSON 代码块，不要其他文字，格式如下：',
    '```json',
    '{"items":[{"text":"","reading":"","meaning":"","kind":"word","pos":"","jlpt":"","jlptPoint":"","example":"","exampleMeaning":"","examples":[{"ja":"","zh":""}],"sceneLine":{"ja":"","zh":""},"note":"","scenes":[]}]}',
    '```',
  ].filter((line, index, all) => line || all[index - 1]).join('\n')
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

/** 按日语原文（不区分平假名片假名、空格）配对。 */
export function matchByText<T extends { text: string }>(items: T[]) {
  const map = new Map<string, T>()
  for (const item of items) {
    const key = normalized(cleanText(item.text))
    if (!map.has(key)) map.set(key, item)
  }
  return (value: string) => map.get(normalized(cleanText(value)))
}

/** AI 给出的词性、JLPT 考点、用法和更多例句，整理成备注的几行。 */
export function fillNote(fill: ChatFill, mainExample = fill.example) {
  const lines: string[] = []
  if (fill.pos.trim()) lines.push('词性：' + fill.pos.trim())
  const level = fill.jlpt.trim().toUpperCase()
  const point = fill.jlptPoint.trim()
  if (level || point) lines.push([level ? 'JLPT ' + level : 'JLPT', point ? '考点：' + point : ''].filter(Boolean).join(' · '))
  if (fill.note.trim()) lines.push(fill.note.trim())
  for (const item of fill.examples) {
    const ja = item.ja.trim()
    if (ja && ja !== mainExample.trim()) lines.push('例：' + ja + (item.zh.trim() ? '（' + item.zh.trim() + '）' : ''))
  }
  const line = fill.sceneLine?.ja.trim()
  if (line && line !== mainExample.trim()) lines.push('场景句：' + line + (fill.sceneLine?.zh.trim() ? '（' + fill.sceneLine.zh.trim() + '）' : ''))
  return lines.join('\n')
}

/** 备注里「场景句：」「例：」开头的句子（由 fillNote 写入，也可以自己写）。 */
export function noteLines(note: string, label: '场景句' | '例') {
  return note.split('\n').flatMap(line => {
    if (!line.startsWith(label + '：')) return []
    const body = line.slice(label.length + 1).trim()
    const match = body.match(/^(.*?)（([^（）]*)）$/u)
    const ja = (match ? match[1] : body).trim()
    return ja ? [{ ja, zh: match ? match[2].trim() : '' }] : []
  })
}

/** 主例句：优先 example，没有时用 examples 的第一句。 */
export function mainExample(fill: ChatFill) {
  if (fill.example.trim()) return { ja: fill.example.trim(), zh: fill.exampleMeaning.trim() }
  const first = fill.examples.find(item => item.ja.trim())
  return { ja: first?.ja.trim() ?? '', zh: first?.zh.trim() ?? '' }
}

/** 把 AI 回复合进预览卡：你自己输入的中文意思保留；读音以本地词典为准（句子除外）；JLPT 等备注保留，新内容追加。 */
export function mergeFill(value: FormValue, fill: ChatFill, scenes: Scene[], keepMeaning: boolean): FormValue {
  const next: FormValue = { ...value, sceneIds: [...value.sceneIds] }
  const kind: EntryKind = fill.kind ?? value.kind
  next.kind = kind
  if (fill.reading.trim() && (!next.reading || kind === 'sentence')) next.reading = fill.reading.trim()
  if (fill.meaning.trim() && !keepMeaning) next.meaning = fill.meaning.trim()
  const example = mainExample(fill)
  if (example.ja) { next.example = example.ja; next.exampleMeaning = example.zh }
  next.note = appendLines(next.note, fillNote(fill, next.example)).slice(0, 2000)
  const picked = scenes.filter(scene => fill.scenes.includes(scene.name)).map(scene => scene.id).slice(0, 2)
  if (picked.length) next.sceneIds = picked
  return next
}
