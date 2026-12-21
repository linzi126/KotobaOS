// 离线 JLPT 中文词典：先查 JLPT 词库（egg rolls 一万词，人工整理），查不到再查「小梦的词书」LDream-wordbook 附带的词典
// （见 public/jlpt-deck/NOTICE.txt 和 public/jlpt/NOTICE.txt）。
import { dictionaryBucket } from './dictionary'
import { deckNote, lookupDeck } from './jlpt-deck'
import { normalized } from './search-keys'

type Row = [reading: string, meaning: string, level: string, example: string, exampleMeaning: string, source: string]
export type JlptEntry = { reading: string; meaning: string; level: string; example: string; exampleMeaning: string; checked: boolean; note: string }
const loaded = new Map<number, Promise<Record<string, Row[]>>>()

export async function lookupJlpt(text: string): Promise<JlptEntry | undefined> {
  const word = await lookupDeck(text).catch(() => undefined)
  if (word) return { reading: word.reading, meaning: word.meaning, level: word.level, example: word.example, exampleMeaning: word.exampleMeaning, checked: true, note: deckNote(word) }
  return lookupTatoeba(text)
}

/** 只查 JLPT 中文词典，例句来自 Tatoeba。 */
export async function lookupTatoeba(text: string): Promise<JlptEntry | undefined> {
  const key = normalized(text)
  if (!key || key.length > 30) return undefined
  const bucket = dictionaryBucket(key)
  let request = loaded.get(bucket)
  if (!request) {
    request = fetch(import.meta.env.BASE_URL + 'jlpt/jlpt-' + String(bucket).padStart(2, '0') + '.json').then(response => {
      if (!response.ok) throw new Error('JLPT 词典暂时不可用。')
      return response.json() as Promise<Record<string, Row[]>>
    }).catch(error => { loaded.delete(bucket); throw error })
    loaded.set(bucket, request)
  }
  const rows = (await request)[key]
  if (!rows?.length) return undefined
  const [reading, meaning, level, example, exampleMeaning, source] = rows[0]
  // ecdict 来源是程序按英文释义自动匹配的中文，提示用户核对。
  return { reading, meaning, level, example, exampleMeaning, checked: source !== 'ecdict', note: level ? 'JLPT ' + level : '' }
}
