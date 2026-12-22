// 单词听写：听发音写出单词。结果不改变复习间隔，写错的由页面提前到今天复习。
import { toHiragana } from './reading'
import type { Entry } from './schema'
import { normalized } from './search-keys'
import { isDue, isNew } from './srs'

/** 每条最近一次听写的时间和对错，只记在本机，用来决定下次先听哪些。 */
export type DictationHistory = Record<string, { at: string; ok: boolean }>
const historyKey = 'kotoba-dictation'

export function loadDictation(): DictationHistory {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(historyKey) ?? '{}')
    return value && typeof value === 'object' && !Array.isArray(value) ? value as DictationHistory : {}
  } catch { return {} }
}
export function recordDictation(id: string, ok: boolean, now = new Date()) {
  try { localStorage.setItem(historyKey, JSON.stringify({ ...loadDictation(), [id]: { at: now.toISOString(), ok } })) } catch { /* 存不下时只影响出题顺序 */ }
}

/** 句子太长，不适合逐字听写。 */
export const canDictate = (entry: Entry) => entry.kind !== 'sentence'
export const isLearned = (entry: Entry) => !isNew(entry)

/** 出题顺序：上次听错的 → 到期的 → 没听写过的（记得越不牢越靠前）→ 很久没听写的。 */
export function pickDictation(entries: Entry[], size: number, history: DictationHistory = {}, now = new Date()): Entry[] {
  const rank = (entry: Entry) => {
    const last = history[entry.id]
    if (last && !last.ok) return 0
    // 刚听写对的不因为到期又马上出现。
    if (isDue(entry, now) && (!last || last.at < entry.due)) return 1
    return last ? 3 : 2
  }
  return entries.filter(canDictate)
    .map(entry => ({ entry, rank: rank(entry), at: history[entry.id]?.at ?? '' }))
    .sort((a, b) => a.rank - b.rank || a.at.localeCompare(b.at) || a.entry.card.stability - b.entry.card.stability || b.entry.createdAt.localeCompare(a.entry.createdAt))
    .slice(0, size).map(item => item.entry)
}

/** 单词读假名：汉字可能有几种读法，按词条里的读音念才不会冤枉人。短语读原文，助词才念得对。 */
export const dictationSpeech = (entry: Pick<Entry, 'kind' | 'text' | 'reading'>) => entry.kind === 'word' && entry.reading.trim() ? entry.reading : entry.text

const key = (text: string) => toHiragana(normalized(text))

/** 写汉字或假名都算对，不分平假名和片假名。 */
export function dictationCorrect(answer: string, entry: Pick<Entry, 'text' | 'reading'>) {
  const value = key(answer)
  return Boolean(value) && (value === key(entry.text) || value === key(entry.reading))
}

const unvoiced = (text: string) => text.normalize('NFD').replace(/[\u3099\u309a]/gu, '')
const withoutLong = (text: string) => text.replace(/ー/gu, '').replace(/(?<=[うくすつぬふむゆるぐずづぶぷゅおこそとのほもよろをごぞどぼぽょ])う/gu, '')
  .replace(/(?<=[えけせてねへめれげぜでべぺ])[いえ]/gu, '').replace(/(?<=[おこそとのほもろごぞどぼぽ])お/gu, '')
  .replace(/(?<=[あかさたなはまやらわがざだばぱゃ])あ/gu, '').replace(/(?<=[いきしちにひみりぎじぢびぴ])い/gu, '')

/** 只写错了一类常见的音时，指出是哪一类。 */
export function dictationTip(answer: string, entry: Pick<Entry, 'text' | 'reading'>) {
  const a = key(answer)
  const b = key(entry.reading || entry.text)
  if (!a || a === b || !/^[ぁ-ゖー]+$/u.test(a + b)) return ''
  if (a.replace(/っ/gu, '') === b.replace(/っ/gu, '')) return '注意促音「っ」：听有没有短暂的停顿。'
  if (unvoiced(a) === unvoiced(b)) return '注意清音和浊音，比如 か 和 が。'
  if (withoutLong(a) === withoutLong(b)) return '注意长音：听元音有没有拉长一拍。'
  return ''
}

/** 正确读音逐个假名对照：没写对的标出来。答案里有汉字时没法对照，返回 undefined。 */
export function dictationDiff(answer: string, entry: Pick<Entry, 'text' | 'reading'>) {
  const a = [...key(answer)]
  const shown = [...(entry.reading || entry.text)]
  const b = shown.map(char => toHiragana(char))
  if (!a.length || !/^[ぁ-ゖー]+$/u.test(a.join('') + b.join(''))) return undefined
  const table = Array.from({ length: a.length + 1 }, () => Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) {
    table[i]![j] = a[i] === b[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!)
  }
  const right = new Set<number>()
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) { right.add(j); i++; j++ } else if (table[i + 1]![j]! >= table[i]![j + 1]!) i++
    else j++
  }
  return shown.map((char, index) => ({ char, ok: right.has(index) }))
}
