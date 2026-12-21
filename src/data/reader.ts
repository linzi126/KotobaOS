// 场景读物：把一个场景里收录的每条表达配上现成的例句。只用词条里保存的例句和随应用发布的离线词典，
// 不生成新句子；查不到就明说没有。来源和许可见 docs/DICTIONARY.md。
import { noteLines } from './chat-ai'
import { sameText } from './entries'
import { lookupTatoeba } from './jlpt'
import { lookupDeck } from './jlpt-deck'
import { lookupWord } from './lookup'
import type { Entry } from './schema'
import { normalized } from './search-keys'

export type Passage = { ja: string; zh: string; source: string }
type Word = Pick<Entry, 'id' | 'text' | 'reading' | 'kind' | 'example' | 'exampleMeaning' | 'meaning' | 'note'>

const kana = /[\p{Script=Hiragana}\p{Script=Katakana}ー]/u
const kanji = /\p{Script=Han}/u

/** 去掉词尾假名：見直す → 見直。没有汉字或没有词尾假名时返回空。 */
function stemOf(text: string) {
  const stem = text.replace(/\p{Script=Hiragana}+$/u, '')
  return stem !== text && kanji.test(stem) ? stem : ''
}

/** 表达在句子里的写法：原样，或变形后的词干（見直した 里的 見直）。找不到返回空。 */
export function formIn(sentence: string, text: string) {
  if (!text) return ''
  if (sentence.includes(text)) return text
  const stem = stemOf(text)
  if ([...stem].length >= 2 && sentence.includes(stem)) return stem
  // 词干只有一个汉字时，前面不能是汉字、后面要接假名：見る 能对上「見た」，对不上「意見」。
  if (stem && new RegExp('(?<!\\p{Script=Han})' + stem + '\\p{Script=Hiragana}', 'u').test(sentence)) return stem
  // 四个假名以上的动词、形容词：はしゃぐ 能对上「はしゃいで」。
  if (/^\p{Script=Hiragana}{3,}[うくぐすつぬぶむるい]$/u.test(text) && sentence.includes(text.slice(0, -1))) return text.slice(0, -1)
  return ''
}

/** 完整的句子排在搭配短语前面，太长的排后面。 */
function rank(ja: string) { return (/[。？！?!」]$/u.test(ja) ? 0 : 1) + (ja.length > 60 ? 2 : 0) }

/** 从候选里挑出可用的：真的含有这条表达、是日语、不重复，最多 limit 条。 */
export function pickPassages(text: string, candidates: Passage[], limit: number): Passage[] {
  const seen = new Set<string>()
  return candidates
    .map(item => ({ ...item, ja: item.ja.trim(), zh: item.zh.trim() }))
    .filter(item => {
      const key = normalized(item.ja)
      if (!item.ja || seen.has(key) || sameText(item.ja, text) || !kana.test(item.ja) || !formIn(item.ja, text)) return false
      seen.add(key)
      return true
    })
    .sort((a, b) => rank(a.ja) - rank(b.ja))
    .slice(0, limit)
}

/** 同一写法读音不同的词（例如 人気 にんき / ひとけ）不混用例句。 */
function sameReading(own: string, other: string) {
  return !own || !other || !kana.test(other) || normalized(own) === normalized(other)
}

async function dictionaryPassages(text: string, reading: string): Promise<Passage[]> {
  const [deck, tatoeba, wiki] = await Promise.all([lookupDeck(text), lookupTatoeba(text), lookupWord(text)])
  const found: Passage[] = []
  if (tatoeba && sameReading(reading, tatoeba.reading)) found.push({ ja: tatoeba.example, zh: tatoeba.exampleMeaning, source: 'Tatoeba' })
  if (deck && sameReading(reading, deck.reading)) found.push({ ja: deck.example, zh: deck.exampleMeaning, source: 'JLPT 词库' })
  for (const item of wiki?.zhExamples ?? []) found.push({ ...item, source: '维基词典' })
  for (const ja of wiki?.examples ?? []) found.push({ ja, zh: '', source: '维基词典' })
  return found
}

/** 一条表达的读物内容，最多三句：词条里的例句、AI 补全时准备的场景句，再用离线词典和备注里的例句补上。词典打不开时抛出错误。 */
export async function passagesFor(entry: Word): Promise<Passage[]> {
  if (entry.kind === 'sentence') return [{ ja: entry.text, zh: entry.meaning, source: '收录的句子' }]
  const own: Passage[] = entry.example.trim() && !sameText(entry.example, entry.text)
    ? [{ ja: entry.example.trim(), zh: entry.exampleMeaning.trim(), source: '词条例句' }] : []
  for (const item of noteLines(entry.note, '场景句').slice(0, 1)) {
    if (!own.some(mine => sameText(mine.ja, item.ja))) own.push({ ...item, source: 'AI 补全的场景句' })
  }
  let extra = await dictionaryPassages(entry.text, entry.reading)
  // お会計 查不到时，用「会計」的例句里真的写作「お会計」的。
  const plain = entry.text.replace(/^[おご御]/u, '')
  if (plain !== entry.text && !pickPassages(entry.text, extra, 1).length) extra = await dictionaryPassages(plain, '')
  const rest = pickPassages(entry.text, extra, 2).filter(item => !own.some(mine => sameText(mine.ja, item.ja)))
  const notes = noteLines(entry.note, '例').map(item => ({ ...item, source: '词条备注' }))
    .filter(item => ![...own, ...rest].some(mine => sameText(mine.ja, item.ja)))
  return [...own, ...rest, ...notes].slice(0, 3)
}

export type Part = { text: string; entryId?: string }

/** 标出句子里收录过的表达。当前这条优先，其次较长的；其他表达要两个字以上才标，避免误标。 */
export function markWords(sentence: string, current: Pick<Entry, 'id' | 'text'>, others: Pick<Entry, 'id' | 'text'>[]): Part[] {
  const marks = [{ id: current.id, form: formIn(sentence, current.text) }]
  const rest = others.filter(entry => entry.id !== current.id)
    .map(entry => ({ id: entry.id, form: formIn(sentence, entry.text) }))
    .filter(mark => [...mark.form].length >= 2)
    .sort((a, b) => b.form.length - a.form.length)
  let parts: Part[] = [{ text: sentence }]
  for (const { id, form } of [...marks, ...rest]) {
    if (!form) continue
    parts = parts.flatMap(part => part.entryId ? [part]
      : part.text.split(form).flatMap((piece, index): Part[] => [
        ...(index ? [{ text: form, entryId: id }] : []), ...(piece ? [{ text: piece }] : []),
      ]))
  }
  return parts
}
