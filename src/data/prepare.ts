// 自动整理：只输入日语，离线推测读音、类型、场景，并从 JLPT 词典带出中文意思和例句。
// 结果只是草稿，用户确认后才写入词库。词典查不到的，可以复制提示词交给 AI 聊天补全（见 chat-ai.ts）。
import { guessScenes } from './auto-scene'
import { lookupJlpt } from './jlpt'
import { definitionNote, lookupJa } from './lookup'
import { appendLines, cleanText, emptyForm, findSame, guessKind, parseBatch, type FormValue } from './entries'
import { suggestReading } from './reading'
import type { Entry, Scene } from './schema'

export type Draft = {
  key: string
  value: FormValue
  duplicate?: Pick<Entry, 'id' | 'text' | 'meaning'>
  /** 是否已用 AI 聊天的回复补全过。 */
  ai: 'used' | 'off'
  /** 中文意思是你自己输入的，AI 不覆盖。 */
  userMeaning?: boolean
  message: string
}

type Options = { scenes: Scene[]; fallbackScenes: string[]; source: string; database?: Parameters<typeof findSame>[1] }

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
  // 日语解释（日本語版ウィクショナリー）写进备注；没有例句时用它的例句。
  const ja = value.kind === 'sentence' ? undefined : await lookupJa(text).catch(() => undefined)
  if (ja) {
    value.note = appendLines(value.note, definitionNote(ja.definitions))
    if (!value.example && ja.examples[0]) value.example = ja.examples[0]
  }

  return {
    key: crypto.randomUUID(), value, userMeaning: Boolean(line.meaning.trim()), ai: 'off', message: notes.join(''),
    duplicate: same && { id: same.id, text: same.text, meaning: same.meaning },
  }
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
