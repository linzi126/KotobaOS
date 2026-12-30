// 自动整理：只输入日语，离线推测读音、类型、场景，并从 JLPT 词典带出中文意思和例句。
// 整理结果可直接收录或单独预览。词典查不到的，可以复制提示词交给 AI 聊天补全（见 chat-ai.ts）。
import { guessScenes } from './auto-scene'
import { lookupJlpt } from './jlpt'
import { definitionNote, lookupWord, zhMeaning, type LookupDetail } from './lookup'
import { appendLines, cleanText, emptyForm, guessKind, type FormValue } from './entries'
import { suggestReading } from './reading'
import type { Scene } from './schema'
import { within } from './within'

export type Draft = {
  key: string
  value: FormValue
  /** 是否已用 AI 聊天的回复补全过。 */
  ai: 'used' | 'off'
  /** 中文意思是你自己输入的，AI 不覆盖。 */
  userMeaning?: boolean
  message: string
}

export type PrepareOptions = { scenes: Scene[]; fallbackScenes: string[]; source: string }
/** 词典没有回应时最多等多久；同一批里等过一次之后，后面的少等一些。 */
export const lookupLimit = { first: 8000, later: 1500 }

export function initialValue(text: string, options: PrepareOptions): FormValue {
  const ids = new Set(options.scenes.map(scene => scene.id))
  const guessed = guessScenes(text, ids)
  const sceneIds = guessed.length ? guessed : options.fallbackScenes.filter(id => ids.has(id))
  return { ...emptyForm(sceneIds, options.source), text, kind: guessKind(text) }
}

/** 详情页已经完成查询，直接采用所选读音和释义，避免启动第二次分词。 */
export function fromLookup(detail: LookupDetail, options: PrepareOptions): FormValue {
  const example = detail.examples[0]
  return {
    ...initialValue(detail.word, options),
    reading: detail.reading, meaning: detail.meaning,
    note: appendLines(detail.note, definitionNote(detail.definitions)).slice(0, 2000),
    example: example?.ja ?? '', exampleMeaning: example?.zh ?? '',
  }
}

export async function prepareOne(line: { text: string; meaning: string }, options: PrepareOptions, wait = { limit: lookupLimit.first }): Promise<Draft> {
  const text = cleanText(line.text)
  const value = initialValue(text, options)
  value.meaning = line.meaning

  let slow = false
  const late = () => { slow = true; wait.limit = lookupLimit.later }
  // 维基词典：中文意思（JLPT 词典没有、或只有自动匹配的时候用）、日语解释（写进备注）和例句。
  const [local, jlpt, word] = await Promise.all([
    within(suggestReading(text), wait.limit, { reading: '' }, late),
    within(lookupJlpt(text), wait.limit, undefined, late),
    value.kind === 'sentence' ? undefined : within(lookupWord(text), wait.limit, undefined, late),
  ])
  value.reading = local.reading
  const notes: string[] = []
  // 离线 JLPT 词典：中文意思、例句、级别和词性。
  if (jlpt) {
    value.reading ||= jlpt.reading
    value.meaning ||= jlpt.meaning
    value.example = jlpt.example
    value.exampleMeaning = jlpt.exampleMeaning
    value.note = jlpt.note
  }
  const wikiMeaning = !line.meaning && word?.zh.length && (!jlpt?.meaning || !jlpt.checked)
  if (wikiMeaning) value.meaning = zhMeaning(word.zh)
  else if (jlpt && !jlpt.checked && !line.meaning) notes.push('中文意思为词典自动匹配，仅供参考。')
  if (slow) notes.push('词典没有及时回应，空着的可以自己填，或跳过后再整理一次。')
  if (word) {
    value.note = appendLines(value.note, definitionNote(word.definitions))
    const example = word.zhExamples[0]
    if (!value.example && example) { value.example = example.ja; value.exampleMeaning = example.zh }
    if (!value.example && word.examples[0]) value.example = word.examples[0]
  }

  return {
    key: crypto.randomUUID(), value, userMeaning: Boolean(line.meaning.trim()), ai: 'off', message: notes.join(''),
  }
}

/** 每行一条；同时最多整理 3 条，整理好一条就回调一条。 */
export async function prepareMany(lines: { text: string; meaning: string }[], options: PrepareOptions, onDraft: (draft: Draft, index: number) => void) {
  const wait = { limit: lookupLimit.first }
  let next = 0
  async function worker() {
    while (next < lines.length) {
      const index = next++
      onDraft(await prepareOne(lines[index]!, options, wait), index)
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, lines.length) }, worker))
}
