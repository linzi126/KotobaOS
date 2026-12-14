// 自动整理：只输入日语，自动推测读音、类型、场景；配置了 AI 时再补中文意思、例句和用法。
// 结果只是草稿，用户确认后才写入词库。
import { guessScenes } from './auto-scene'
import { lookupJlpt } from './jlpt'
import { cleanText, emptyForm, findSame, guessKind, parseBatch, type FormValue } from './entries'
import { suggestReading } from './reading'
import type { Entry, Scene } from './schema'
import type { AiConfig } from './settings'

export type Draft = {
  key: string
  value: FormValue
  duplicate?: Pick<Entry, 'id' | 'text' | 'meaning'>
  ai: 'used' | 'off' | 'failed'
  /** 中文意思是你自己输入的，AI 不覆盖。 */
  userMeaning?: boolean
  message: string
}

type Options = { scenes: Scene[]; fallbackScenes: string[]; source: string; ai?: AiConfig; database?: Parameters<typeof findSame>[1] }

export function hasAi(config?: AiConfig): config is AiConfig {
  return Boolean(config?.apiKey.trim())
}

export async function prepareOne(line: { text: string; meaning: string }, options: Options): Promise<Draft> {
  const text = cleanText(line.text)
  const value: FormValue = { ...emptyForm([], options.source), text, meaning: line.meaning, kind: guessKind(text) }
  const ids = new Set(options.scenes.map(scene => scene.id))
  const guessed = guessScenes(text, ids)
  value.sceneIds = guessed.length ? guessed : options.fallbackScenes.filter(id => ids.has(id))

  const [same] = await findSame(text, options.database)
  const local = await suggestReading(text)
  value.reading = local.reading
  const notes: string[] = []
  // 离线 JLPT 词典：中文意思、例句、级别和词性。
  const jlpt = await lookupJlpt(text).catch(() => undefined)
  if (jlpt) {
    value.reading ||= jlpt.reading
    value.meaning ||= jlpt.meaning
    value.example = jlpt.example
    value.exampleMeaning = jlpt.exampleMeaning
    value.note = jlpt.note
    if (!jlpt.checked && !line.meaning) notes.push('中文意思为词典自动匹配，仅供参考。')
  }

  const draft: Draft = {
    key: crypto.randomUUID(), value, userMeaning: Boolean(line.meaning.trim()), ai: 'off', message: notes.join(''),
    duplicate: same && { id: same.id, text: same.text, meaning: same.meaning },
  }
  if (!hasAi(options.ai)) return draft

  try {
    const { aiFill } = await import('./ai')
    const result = await aiFill(options.ai, text, [], options.scenes.map(scene => scene.name))
    // 本地词典的单词读音更可靠；句子和词典查不到的用 AI 的读音。
    if (!value.reading || value.kind === 'sentence') value.reading = result.reading
    // AI 的意思结合了场景，优先于词典；你自己写的意思始终保留。
    value.meaning = line.meaning || result.meaning || value.meaning
    value.kind = result.kind
    if (result.example) { value.example = result.example; value.exampleMeaning = result.exampleMeaning }
    value.note = [value.note, result.note].filter(Boolean).join('\n')
    draft.message = ''
    const picked = options.scenes.filter(scene => result.scenes.includes(scene.name)).map(scene => scene.id)
    if (picked.length) value.sceneIds = picked
    draft.ai = 'used'
  } catch (error) {
    draft.ai = 'failed'
    draft.message = error instanceof Error ? error.message : 'AI 整理失败。'
  }
  return draft
}

/** 每行一条；同时最多整理 3 条，整理好一条就回调一条。 */
export async function prepareMany(raw: string, options: Options, onDraft: (draft: Draft, index: number) => void) {
  const lines = parseBatch(raw)
  let next = 0
  async function worker() {
    while (next < lines.length) {
      const index = next++
      onDraft(await prepareOne(lines[index], options), index)
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, lines.length) }, worker))
  return lines.length
}
