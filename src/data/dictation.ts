// 单词听写：每个词分三步，听懂 → 会写 → 会用，答对进一步，答错退一步。
// 结果不改变复习间隔，答错的由页面提前到今天复习。
import { kanjiReadings, type KanjiReadings } from './lookup'
import { formIn } from './reader'
import { toHiragana } from './reading'
import type { Entry } from './schema'
import { normalized } from './search-keys'
import { isDue, isNew, mastery } from './srs'
import { within } from './within'

/** 题型：听读音想意思、看中文写日语、听读音写日语、例句填空。 */
export type DictationKind = 'meaning' | 'recall' | 'listen' | 'fill'
export type DictationStep = 0 | 1 | 2
/** 每条最近一次听写的时间、对错、题型，和下次该到第几步。只记在本机。旧记录没有后两项。 */
export type DictationRecord = { at: string; ok: boolean; kind?: DictationKind; step?: DictationStep }
export type DictationHistory = Record<string, DictationRecord>
const historyKey = 'kotoba-dictation'

export function loadDictation(): DictationHistory {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(historyKey) ?? '{}')
    return value && typeof value === 'object' && !Array.isArray(value) ? value as DictationHistory : {}
  } catch { return {} }
}
export function recordDictation(id: string, ok: boolean, kind: DictationKind, step: DictationStep, now = new Date()) {
  const next = Math.min(2, Math.max(0, step + (ok ? 1 : -1))) as DictationStep
  try { localStorage.setItem(historyKey, JSON.stringify({ ...loadDictation(), [id]: { at: now.toISOString(), ok, kind, step: next } satisfies DictationRecord })) } catch { /* 存不下时只影响出题 */ }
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

/** 这个词现在该到第几步。没听写过的看复习进度：已经熟悉的直接从「会写」开始。 */
export function dictationStep(entry: Pick<Entry, 'card'>, record?: DictationRecord): DictationStep {
  if (record) return record.step ?? (record.ok ? 1 : 0)
  return ['familiar', 'mastered'].includes(mastery(entry.card)) ? 1 : 0
}

/** 出哪种题：第 2 步看中文和听读音轮流，第 3 步填空和写日语轮流。turn 是这一轮的第几个，让同一轮的题型错开。 */
export function dictationKind(entry: Entry, step: DictationStep, record?: DictationRecord, turn = 0): DictationKind {
  const hasMeaning = Boolean(entry.meaning.trim())
  if (step === 0 && hasMeaning) return 'meaning'
  if (step === 2 && record?.kind !== 'fill' && blankIn(entry)) return 'fill'
  if (!hasMeaning) return 'listen'
  if (record?.kind === 'recall') return 'listen'
  if (record?.kind === 'listen') return 'recall'
  return turn % 2 ? 'listen' : 'recall'
}

const han = /\p{Script=Han}/u
/** 例句里的词其实是另一个词的一部分：日曜日 里的 日、もうす 里的 もう。 */
function partOfOther(form: string, before: string, after: string) {
  if (/^\p{Script=Han}$/u.test(form)) return han.test(before) || han.test(after)
  if (/^[\p{Script=Katakana}ー]+$/u.test(form)) return /[\p{Script=Katakana}ー]/u.test(before + after)
  return /^\p{Script=Hiragana}{1,2}$/u.test(form) && /\p{Script=Hiragana}/u.test(after)
}

/** 把词条自己的例句挖空。找不到这个词、分不清是不是这个词，或挖空后还看得到答案时，不出填空题。 */
export function blankIn(entry: Pick<Entry, 'text' | 'reading' | 'meaning' | 'example' | 'exampleMeaning'>) {
  const sentence = entry.example.trim()
  if (!sentence || !(entry.exampleMeaning.trim() || entry.meaning.trim()) || normalized(sentence) === normalized(entry.text)) return undefined
  let form = formIn(sentence, entry.text)
  if (!form || (form !== entry.text && !han.test(form))) return undefined
  // 食べる 在「食べました」里挖「食べ」，不只挖「食」。
  if (entry.text.startsWith(form)) for (const char of entry.text.slice(form.length)) {
    if (sentence.split(form + char).length !== sentence.split(form).length) break
    form += char
  }
  const parts = sentence.split(form)
  const unclear = parts.slice(1).some((after, index) => partOfOther(form, [...parts[index]!].at(-1) ?? '', [...after][0] ?? ''))
  if (unclear || (entry.reading.length > 1 && parts.join(' ').includes(entry.reading))) return undefined
  return { parts, form }
}

/** 中文里带着日语原文时先遮住，免得题目里就有答案。 */
export const withoutAnswer = (text: string, entry: Pick<Entry, 'text'>) => entry.text ? text.split(entry.text).join('＿＿') : text

/** 近义词很多，先告诉有几个假名、怎么开头。 */
export function dictationClue(entry: Pick<Entry, 'text' | 'reading'>) {
  const letters = [...(entry.reading || entry.text)]
  return `${letters.length} 个${/^[ぁ-ゖァ-ヺー]+$/u.test(letters.join('')) ? '假名' : '字'}，「${letters[0]}」开头`
}

/** 单词读假名：汉字可能有几种读法，按词条里的读音念才不会冤枉人。短语读原文，助词才念得对。 */
export const dictationSpeech = (entry: Pick<Entry, 'kind' | 'text' | 'reading'>) => entry.kind === 'word' && entry.reading.trim() ? entry.reading : entry.text

const key = (text: string) => toHiragana(normalized(text))

/** 写汉字或假名都算对，不分平假名和片假名。 */
export function dictationCorrect(answer: string, entry: Pick<Entry, 'text' | 'reading'>) {
  const value = key(answer)
  return Boolean(value) && (value === key(entry.text) || value === key(entry.reading))
}

/** 例句里变形后的写法和读音。 */
function inflectedForm(entry: Entry) {
  const form = blankIn(entry)?.form
  if (!form || form === entry.text) return undefined
  const ending = entry.text.startsWith(form) ? entry.text.slice(form.length) : ''
  const reading = ending && entry.reading.endsWith(ending) ? entry.reading.slice(0, -ending.length) : ''
  return { text: form, reading }
}
/** 填空：填原形，或例句里变形后的写法（汉字、假名都行）。 */
export function fillCorrect(answer: string, entry: Entry) {
  const form = inflectedForm(entry)
  return dictationCorrect(answer, entry) || Boolean(form && dictationCorrect(answer, form))
}

/** 混着汉字和假名的写法能不能念成这串假名。 */
function readsAs(written: string, kana: string, readings: KanjiReadings): boolean {
  if (!written || !kana) return written === kana
  if (!han.test([...written][0]!)) return written[0] === kana[0] && readsAs(written.slice(1), kana.slice(1), readings)
  for (const [run, sounds] of readings) if (written.startsWith(run)) for (const sound of sounds) {
    if (kana.startsWith(sound) && readsAs(written.slice(run.length), kana.slice(sound.length), readings)) return true
  }
  return false
}
/** 有没有可能是另一种写法：不用查词典就能排除大多数写错的。 */
function maySame(answer: string, entry: Pick<Entry, 'text' | 'reading'>) {
  const [written, text] = [key(answer), key(entry.text)]
  const lacks = (from: string, other: string) => [...from].some(char => han.test(char) && !other.includes(char))
  if (!written || (lacks(text, written) && lacks(written, text))) return false
  return han.test(written) || (han.test(text) && !entry.reading.trim())
}
/**
 * 同一个词的另一种写法：ともいえる / とも言える、打ち合わせ / 打ちあわせ / 打合せ。
 * 原文的汉字换成了别的汉字（会計 / 会形）是写错，念得一样也不算。
 */
export function sameWord(answer: string, entry: Pick<Entry, 'text' | 'reading'>, readings: KanjiReadings) {
  const [written, text, reading] = [key(answer), key(entry.text), key(entry.reading)]
  if (!maySame(answer, entry)) return false
  const kana = reading || text
  if (!han.test(kana)) return readsAs(written, kana, readings)
  // 词条有汉字却没填读音时，反过来看词条能不能念成写的假名。
  return !han.test(written) && readsAs(text, written, readings)
}
/** 直接比对不上时，查离线词典看是不是同一个词的另一种写法。词典打不开时按没对上算。 */
export async function dictationSame(answer: string, entry: Entry, kind: DictationKind) {
  const form = kind === 'fill' ? inflectedForm(entry) : undefined
  const targets = [entry, form].filter(item => item !== undefined).filter(item => maySame(answer, item))
  if (!targets.length) return false
  const text = key(answer) + ' ' + key(entry.text)
  const readings = await within(kanjiReadings(text), 3000, new Map() as KanjiReadings)
  return targets.some(item => sameWord(answer, item, readings))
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
