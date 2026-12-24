// 给词条配插图。词表是人工挑选的（design/pictures.txt），只在词义确实对得上时才有图，不猜。
import words from './pictures.json'

const table = new Map(Object.entries(words))
const kanji = /\p{Script=Han}/u
const suffix = /(?:する|します|をする)$/u

function exact(text: string) {
  const plain = text.replace(suffix, '')
  const bare = /^[おご]/u.test(plain) && kanji.test(plain) ? plain.slice(1) : plain
  return table.get(text) ?? table.get(plain) ?? table.get(bare)
}

// 短语和句子：找里面最长的有图的词。前面不能连着汉字，后面要接助词、です、します 或结束，避免把「大人しい」认成「大人」。
// 「お願いします」「すみません」这类客气话排在最后，先看句子说的是什么。
const polite = new Set([table.get('お願い'), table.get('すみません')])
const phraseWords = [...table.keys()].filter(word => kanji.test(word) && word.length > 1 || /^[\p{Script=Katakana}ー]{3,}$/u.test(word))
  .sort((a, b) => Number(polite.has(table.get(a))) - Number(polite.has(table.get(b))) || b.length - a.length)
const after = /^(?:$|[はがをにでとのもへや、。？！?!…\s]|から|まで|より|です|でし|だ|な[のい。]|し[たてまな]|する|お願い|ください)/u
function inside(text: string) {
  for (const word of phraseWords) {
    const at = text.indexOf(word)
    if (at < 0) continue
    const before = text[at - 1] ?? ''
    if (kanji.test(word[0]!) ? kanji.test(before) : /[\p{Script=Katakana}ー]/u.test(before)) continue
    if (after.test(text.slice(at + word.length)) || !kanji.test(word.at(-1)!) && kanji.test(word)) return table.get(word)
  }
}

/** 返回图片名；没有合适的图时返回 undefined。 */
export function pictureFor(entry: { text: string; kind?: string }) {
  const text = entry.text.normalize('NFKC').trim().replace(/^[〜~]|[。！!？?]$/gu, '')
  return exact(text) ?? (entry.kind === 'phrase' || entry.kind === 'sentence' ? inside(text) : undefined)
}
