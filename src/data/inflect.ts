// 判断搜索词是不是某个词的变形：食べました → 食べる、高かった → 高い、予約します → 予約。
// 按活用规则列出常见的接续；打到一半（食べまし）也算。
const masu = 'ます ました ません ませんでした ませんか ましょう ましょうか ますか ましたか まして たい たいです たくない たくて たかった たくなかった ながら やすい にくい すぎる すぎた すぎて そう そうです なさい かた 方'.split(' ')
const nai = 'ない ないで ないです ないと なかった なくて なくても なければ なきゃ なく ず ずに'.split(' ')
const te = ' いる いた います いました いません いない る た ます ました ください くださいませんか くれる くれた もらう もらった もらえますか あげる しまう しまった みる みた みます おく おいた おきます ある あった も は から いく いった くる きた ほしい'.split(' ')
const ta = ' ら り の こと です んです'.split(' ')
const join = (head: string, tails: string[]) => tails.map(tail => head + tail)
/** 「る」结尾一段动词去掉「る」以后的接续，可能形和被动形也用它。 */
const ichidan = ['る', 'れば', 'よう', 'ろ', ...masu, ...nai, ...join('て', te), ...join('た', ta)]
const ichidanAll = [...ichidan, ...join('られ', ichidan), ...join('させ', ichidan)]
const godan: Record<string, [string, string, string, string, string, string]> = {
  う: ['わ', 'い', 'え', 'お', 'って', 'った'], く: ['か', 'き', 'け', 'こ', 'いて', 'いた'], ぐ: ['が', 'ぎ', 'げ', 'ご', 'いで', 'いだ'],
  す: ['さ', 'し', 'せ', 'そ', 'して', 'した'], つ: ['た', 'ち', 'て', 'と', 'って', 'った'], ぬ: ['な', 'に', 'ね', 'の', 'んで', 'んだ'],
  ぶ: ['ば', 'び', 'べ', 'ぼ', 'んで', 'んだ'], む: ['ま', 'み', 'め', 'も', 'んで', 'んだ'], る: ['ら', 'り', 'れ', 'ろ', 'って', 'った'],
}
const godanTails = Object.fromEntries(Object.entries(godan).map(([last, [a, i, e, o, teForm, taForm]]) => [last, [
  ...join(a, nai), ...join(a + 'れ', ichidan), ...join(a + 'せ', ichidan), ...join(i, masu), e, e + 'ば', ...join(e, ichidan), o + 'う', ...join(teForm, te), ...join(taForm, ta),
]]))
const iku = [...join('って', te), ...join('った', ta)]
const suru = ['する', 'すれば', 'しよう', 'せず', ...join('し', masu), ...join('し', nai), ...join('して', te), ...join('した', ta), ...join('され', ichidan), ...join('させ', ichidan), ...join('でき', ichidan)]
const kuru = ['くれば', 'こい', 'こよう', ...join('き', masu), ...join('こ', nai), ...join('きて', te), ...join('きた', ta), ...join('こられ', ichidan)]
const adjective = 'かった かったです くない くないです くなかった くなかったです くありません くて く くなる くなった ければ さ そう そうです すぎる すぎた'.split(' ')
const noun = 'な に の を が は で と も だ だった です でした じゃない ではない'.split(' ')

/** word 是词典形，query 是平假名或带汉字的搜索词，两边都要先统一成平假名。 */
export function isInflected(query: string, word: string) {
  if ([...word].length < 2 || query === word) return false
  const after = (stem: string, tails: string[]) => {
    if (!query.startsWith(stem)) return false
    const rest = query.slice(stem.length)
    return Boolean(rest) && tails.some(tail => tail.startsWith(rest))
  }
  const stem = word.slice(0, -1)
  const last = word.at(-1)!
  if (word === 'する' || word.endsWith('する')) return after(word.slice(0, -2), suru)
  if (word === 'くる' || word.endsWith('てくる')) return after(word.slice(0, -2), kuru)
  if (word === 'いい' || word === '良い') return after(word === 'いい' ? 'よ' : '良', adjective)
  if (last === 'い' && after(stem, adjective)) return true
  if (last === 'る' && after(stem, ichidanAll)) return true
  if (godanTails[last] && after(stem, godanTails[last]!)) return true
  if (/(?:行く|いく)$/u.test(word) && after(stem, iku)) return true
  // 名词和な形容词：予約します → 予約，静かな → 静か。动词、形容词的词典形后面不这样接。
  return !/[うくぐすつぬぶむるい]$/u.test(word) && (after(word, suru) || after(word, noun))
}
