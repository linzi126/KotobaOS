// 拆开看：把一句日语拆成里面的词，读音和意思取自随应用发布的 JLPT 词库，查不到的不列、不猜。
import type { DeckWord } from './jlpt-deck'
import { isInflected } from './inflect'

export type SentenceWord = { text: string; reading: string; meaning: string }
type Source = Pick<DeckWord, 'text' | 'reading' | 'meaning'>

const kanji = /\p{Script=Han}/u
const katakana = /[\p{Script=Katakana}ー]/u
const conjugates = /[うくぐすつぬぶむるい]$/u
const skipped = new Set('する ある いる なる こと これ それ あれ この その あの もの ため ところ とき よう です ます という という 一 二 三 四 五 六 七 八 九 十 百 千 万'.split(' '))

type Index = Map<string, Source[]>
/** 按第一个字分组；words 要按级别从易到难排列，写法相同时用前面的。 */
export function breakdownIndex(words: Source[]): Index {
  const index: Index = new Map()
  const seen = new Set<string>()
  for (const word of words) {
    const text = word.text.replace(/^[〜～]|[〜～]$/gu, '')
    if (!text || !word.meaning || seen.has(text) || skipped.has(text)) continue
    seen.add(text)
    const list = index.get(text[0]!) ?? []
    list.push({ text, reading: word.reading.replace(/^[〜～]|[〜～]$/gu, ''), meaning: word.meaning })
    index.set(text[0]!, list)
  }
  return index
}

/** 词的边界。浏览器没有分词功能时返回空，这时只认汉字和片假名开头的词。 */
function boundaries(text: string) {
  if (typeof Intl === 'undefined' || !('Segmenter' in Intl)) return undefined
  const marks = new Set([text.length])
  for (const part of new Intl.Segmenter('ja', { granularity: 'word' }).segment(text)) marks.add(part.index)
  return marks
}

export function breakdown(sentence: string, index: Index): SentenceWord[] {
  const marks = boundaries(sentence)
  const found = new Map<string, SentenceWord>()
  for (let at = 0; at < sentence.length;) {
    const first = sentence[at]!
    const solid = kanji.test(first) || katakana.test(first)
    const before = sentence[at - 1] ?? ''
    let best: { word: Source; length: number } | undefined
    if (solid ? !katakana.test(first) || !katakana.test(before) : marks?.has(at)) {
      for (const word of index.get(first) ?? []) {
        let length = 0
        if (sentence.startsWith(word.text, at)) {
          const end = at + word.text.length
          const next = sentence[end] ?? ''
          const single = word.text.length === 1 && (kanji.test(before) || kanji.test(next))
          const cut = katakana.test(word.text.at(-1)!) && katakana.test(next)
          if (!single && !cut && (solid || word.text.length >= 3 && marks?.has(end))) length = word.text.length
        }
        if (conjugates.test(word.text)) {
          for (let size = Math.min(12, sentence.length - at); size > Math.max(length, solid ? 1 : 3); size--) {
            if (isInflected(sentence.slice(at, at + size), word.text)) { length = size; break }
          }
        }
        if (length && (!best || length > best.length)) best = { word, length }
      }
    }
    if (best) {
      if (!found.has(best.word.text)) found.set(best.word.text, { ...best.word })
      at += best.length
    } else at++
  }
  return [...found.values()]
}

/** 只留前两个意思，括号里的说明不要。 */
export function shortMeaning(meaning: string) {
  return meaning.replace(/[（(][^）)]*[)）]/gu, '').split(/[；;，,、]/u).map(part => part.trim()).filter(Boolean).slice(0, 2).join('；') || meaning
}
