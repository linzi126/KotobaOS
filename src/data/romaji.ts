// 罗马音和假名互转，只用于搜索。训令式、平文式和输入法打法（si / shi、tya / cha、wo）都归成同一种写法再比较。
import { toHiragana } from './reading'

const table: Record<string, string> = {}
const rows: [string, string][] = [
  ['', 'あいうえお'], ['k', 'かきくけこ'], ['s', 'さしすせそ'], ['t', 'たちつてと'], ['n', 'なにぬねの'], ['h', 'はひふへほ'], ['m', 'まみむめも'], ['r', 'らりるれろ'],
  ['g', 'がぎぐげご'], ['z', 'ざじずぜぞ'], ['d', 'だぢづでど'], ['b', 'ばびぶべぼ'], ['p', 'ぱぴぷぺぽ'],
]
for (const [consonant, kana] of rows) [...kana].forEach((char, index) => { table[char] = consonant + 'aiueo'[index] })
Object.assign(table, { や: 'ya', ゆ: 'yu', よ: 'yo', わ: 'wa', ゐ: 'i', ゑ: 'e', を: 'wo', ん: 'n', ふ: 'fu', ゔ: 'vu', ー: '-' })
const smallY: Record<string, string> = { ゃ: 'a', ゅ: 'u', ょ: 'o' }
const smallVowel: Record<string, string> = { ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o' }

/** 统一写法。假名转出来的和用户打的都要经过这里，才能直接比较。 */
export function canonicalRomaji(value: string) {
  return value.toLowerCase().replace(/[āâ]/gu, 'aa').replace(/[īî]/gu, 'ii').replace(/[ūû]/gu, 'uu').replace(/[ēê]/gu, 'ee').replace(/[ōô]/gu, 'ou')
    .replace(/['’\s]/gu, '').replace(/l/gu, 'r')
    .replace(/sy/gu, 'sh').replace(/ty|cy/gu, 'ch').replace(/[zjd]y/gu, 'j')
    .replace(/si/gu, 'shi').replace(/ti/gu, 'chi').replace(/tu/gu, 'tsu').replace(/(?<![sc])hu/gu, 'fu').replace(/[zd]i/gu, 'ji').replace(/dz?u/gu, 'zu')
    .replace(/tch/gu, 'cch').replace(/zj/gu, 'jj').replace(/m(?=[bp])/gu, 'n').replace(/wo/gu, 'o')
}
/** 不计较长音和 n 的个数：tokyo 能找到 とうきょう，honn 能找到 ほん。 */
export function looseRomaji(value: string) {
  return value.replace(/-/gu, '').replace(/ou|oo/gu, 'o').replace(/uu/gu, 'u').replace(/aa/gu, 'a').replace(/ii/gu, 'i').replace(/ee/gu, 'e').replace(/n{2,}/gu, 'n')
}

/** 假名转罗马音，其他字符原样保留；所以打到一半的「かいk」也能比较。 */
export function kanaToRomaji(value: string) {
  let out = ''
  let double = false
  for (const char of toHiragana(value.normalize('NFKC'))) {
    if (char === 'っ') { double = true; continue }
    const y = smallY[char]
    const vowel = smallVowel[char]
    if ((y || vowel) && /[a-z]$/u.test(out)) {
      const last = out.at(-1)!
      const stem = out.slice(0, -1)
      if (y) out = stem + (stem.endsWith('f') ? '' : 'y') + y
      else if (last === 'i') out = stem + 'y' + vowel
      else if (last === 'u' && !/[a-z]$/u.test(stem.slice(-1))) out = stem + 'w' + vowel
      else out = stem + vowel
      continue
    }
    const piece = table[char] ?? vowel ?? char
    out += (double && /^[a-z]/u.test(piece) ? piece[0] : '') + piece
    double = false
  }
  return canonicalRomaji(out)
}

const syllables = new Map<string, string>()
for (const char of Object.keys(table)) {
  if (char === 'ん' || char === 'ー') continue
  for (const kana of [char, ...'きしちにひみりぎじびぴ'.includes(char) ? ['ゃ', 'ゅ', 'ょ'].map(small => char + small) : []]) {
    const key = kanaToRomaji(kana)
    if (!syllables.has(key)) syllables.set(key, kana)
  }
}
/** 罗马音转平假名；有拼不成假名的部分时返回空。 */
export function romajiToKana(value: string) {
  const text = canonicalRomaji(value)
  let out = ''
  for (let i = 0; i < text.length;) {
    const length = [4, 3, 2, 1].find(size => i + size <= text.length && syllables.has(text.slice(i, i + size)))
    if (length) { out += syllables.get(text.slice(i, i + length)); i += length; continue }
    if (text[i] === '-') out += 'ー'
    else if (text[i] === 'n') out += 'ん'
    else if (text[i] === text[i + 1]) out += 'っ'
    else return ''
    i++
  }
  return out
}
