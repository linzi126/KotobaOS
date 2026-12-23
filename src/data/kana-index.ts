// 词库右侧的五十音索引：按读音的第一个假名分段，像电话本一样定位。
import { toHiragana } from './reading'
import type { Entry } from './schema'
import { normalized } from './search-keys'

export const kanaRows = [
  { label: 'あ', kana: 'あいうえお' }, { label: 'か', kana: 'かきくけこ' }, { label: 'さ', kana: 'さしすせそ' },
  { label: 'た', kana: 'たちつてと' }, { label: 'な', kana: 'なにぬねの' }, { label: 'は', kana: 'はひふへほ' },
  { label: 'ま', kana: 'まみむめも' }, { label: 'や', kana: 'やゆよ' }, { label: 'ら', kana: 'らりるれろ' },
  { label: 'わ', kana: 'わをん' }, { label: '#', kana: '#' },
] as const
const order = kanaRows.map(row => row.kana).join('')
const variants: Record<string, string> = { ぁ: 'あ', ぃ: 'い', ぅ: 'う', ぇ: 'え', ぉ: 'お', っ: 'つ', ゃ: 'や', ゅ: 'ゆ', ょ: 'よ', ゎ: 'わ', ゐ: 'い', ゑ: 'え', ゕ: 'か', ゖ: 'け' }

/** 去掉开头的「〜」、括号等符号，用来排序和取第一个假名。 */
function sortKey(entry: Pick<Entry, 'text' | 'reading'>) {
  return toHiragana(normalized(entry.reading || entry.text)).replace(/^[^\p{L}\p{N}]+/u, '')
}
/** 所在的段：清浊音、大小假名、平片假名归到一起。没有读音的汉字、字母和数字归到「#」。 */
export function kanaOf(entry: Pick<Entry, 'text' | 'reading'>) {
  const first = [...sortKey(entry)][0] ?? ''
  const plain = first.normalize('NFD').replace(/[\u3099\u309a]/gu, '')
  const kana = variants[plain] ?? plain
  return kana && order.includes(kana) ? kana : '#'
}

export type KanaSection = { kana: string; items: Entry[] }
export function kanaSections(entries: Entry[]): KanaSection[] {
  const collator = new Intl.Collator('ja')
  const groups = new Map<string, { key: string; entry: Entry }[]>()
  for (const entry of entries) {
    const kana = kanaOf(entry)
    const group = groups.get(kana)
    const item = { key: sortKey(entry), entry }
    if (group) group.push(item)
    else groups.set(kana, [item])
  }
  return [...order].filter(kana => groups.has(kana)).map(kana => ({
    kana, items: groups.get(kana)!.sort((a, b) => collator.compare(a.key, b.key) || collator.compare(a.entry.text, b.entry.text)).map(item => item.entry),
  }))
}

/**
 * 索引条上的位置（0 到 1）对应哪一段。fine 为 false 时跳到这一行的开头；
 * 滑动时为 true，在这一行里按有词的假名细分。这一行没有词时取后面最近的，后面也没有就取前面的。
 */
export function kanaAt(position: number, available: string[], fine = false): string | undefined {
  if (!available.length) return undefined
  const scaled = Math.min(Math.max(position, 0), 0.9999) * kanaRows.length
  const index = Math.floor(scaled)
  const inRow = [...kanaRows[index]!.kana].filter(kana => available.includes(kana))
  if (inRow.length) return inRow[fine ? Math.floor((scaled - index) * inRow.length) : 0]
  const start = order.indexOf(kanaRows[index]!.label)
  return available.find(kana => order.indexOf(kana) > start) ?? available.at(-1)
}
