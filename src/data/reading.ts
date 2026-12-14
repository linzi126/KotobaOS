import { lookupDictionary } from './dictionary'

const kanji = /\p{Script=Han}/u

export function toHiragana(value: string) {
  return value.replace(/[ァ-ヶ]/gu, letter => String.fromCharCode(letter.charCodeAt(0) - 96))
}

/**
 * 离线推测读音：先查 JMdict 常用词，查不到再用 Kuromoji 分词拼出整句读音。
 * 没有汉字时不需要读音。
 */
export async function suggestReading(text: string): Promise<{ reading: string }> {
  const value = text.trim()
  if (!value || !kanji.test(value)) return { reading: '' }
  try {
    const [reading] = await lookupDictionary(value)
    if (reading) return { reading: toHiragana(reading) }
  } catch { /* 词典暂时不可用，改用分词 */ }
  try {
    const { suggestRuby } = await import('./morphology')
    const parts = await suggestRuby(value)
    if (parts.some(part => kanji.test(part.text) && !part.reading)) return { reading: '' }
    return { reading: toHiragana(parts.map(part => part.reading || part.text).join('')) }
  } catch {
    return { reading: '' }
  }
}
