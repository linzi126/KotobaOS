// JLPT 词库：N5–N1 约一万词（数据来自 5mdld/anki-jlpt-decks，CC BY-NC 4.0，见 public/jlpt-deck/NOTICE.txt）。
import { db } from './db'
import { cleanText, findSame } from './entries'
import { entrySchema, type Entry } from './schema'
import { normalized } from './search-keys'
import { newCard } from './srs'

export const jlptLevels = ['N5', 'N4', 'N3', 'N2', 'N1'] as const
export type JlptLevel = typeof jlptLevels[number]
export const freqLabels = ['', '高频', '中频', '低频'] as const
export const deckSource = 'JLPT 词库'

type Row = [id: string, text: string, reading: string, pos: string, meaning: string, example: string, exampleMeaning: string, freq: number, flags: string]
export type DeckWord = {
  id: string; level: JlptLevel; text: string; reading: string; pos: string; meaning: string
  example: string; exampleMeaning: string; freq: 0 | 1 | 2 | 3; katakana: boolean; onomatopoeia: boolean
}

export function toWord(row: Row, level: JlptLevel): DeckWord {
  const [id, text, reading, pos, meaning, example, exampleMeaning, freq, flags] = row
  return {
    id: level + '-' + id, level, text, reading, pos, meaning, example, exampleMeaning,
    freq: (freq >= 1 && freq <= 3 ? freq : 0) as DeckWord['freq'], katakana: flags.includes('k'), onomatopoeia: flags.includes('o'),
  }
}

const loaded = new Map<JlptLevel, Promise<DeckWord[]>>()

export function loadLevel(level: JlptLevel): Promise<DeckWord[]> {
  let request = loaded.get(level)
  if (!request) {
    request = fetch(import.meta.env.BASE_URL + 'jlpt-deck/' + level.toLowerCase() + '.json').then(response => {
      if (!response.ok) throw new Error('JLPT 词库暂时打不开，请检查网络后重试。')
      return response.json() as Promise<Row[]>
    }).then(rows => rows.map(row => toWord(row, level))).catch(error => { loaded.delete(level); throw error })
    loaded.set(level, request)
  }
  return request
}

let index: Promise<Map<string, DeckWord>> | undefined

/** 按写法查 JLPT 词库；同一写法在多个级别出现时取较低级别。 */
export async function lookupDeck(text: string): Promise<DeckWord | undefined> {
  const key = normalized(cleanText(text))
  if (!key || key.length > 30) return undefined
  index ??= Promise.all(jlptLevels.map(loadLevel)).then(levels => {
    const map = new Map<string, DeckWord>()
    for (const word of levels.flat()) {
      const own = normalized(word.text.replace(/^〜|〜$/gu, ''))
      if (!map.has(own)) map.set(own, word)
    }
    return map
  }).catch(error => { index = undefined; throw error })
  return (await index).get(key)
}

export function deckNote(word: DeckWord) {
  return ['JLPT ' + word.level, freqLabels[word.freq], word.pos].filter(Boolean).join(' · ')
}

export function deckWordText(word: DeckWord) {
  return word.text.replace(/^〜|〜$/gu, '') || word.text
}

type DeckUndo = { at: string; added: string[]; merged: Entry[] }

/** 把选中的 JLPT 单词加入学习（一个事务）。已有的表达只补场景和空着的内容。记下改动，可以撤销。 */
export async function importDeckWords(words: DeckWord[], sceneIds: string[], database = db, now = new Date()) {
  const timestamp = now.toISOString()
  return database.transaction('rw', [database.entries, database.settings], async () => {
    const undo: DeckUndo = { at: timestamp, added: [], merged: [] }
    const seen = new Set<string>()
    for (const word of words) {
      const text = deckWordText(word)
      if (seen.has(normalized(text))) continue
      seen.add(normalized(text))
      const [existing] = await findSame(text, database)
      if (existing) {
        const next = entrySchema.parse({
          ...existing,
          sceneIds: [...new Set([...existing.sceneIds, ...sceneIds])],
          reading: existing.reading || word.reading,
          meaning: existing.meaning && !existing.meaning.startsWith('（英）') ? existing.meaning : word.meaning,
          example: existing.example || word.example,
          exampleMeaning: existing.example ? existing.exampleMeaning : word.exampleMeaning,
          note: existing.note || deckNote(word),
        })
        if (JSON.stringify(next) !== JSON.stringify(existing)) {
          undo.merged.push(existing)
          await database.entries.put({ ...next, updatedAt: timestamp })
        }
        continue
      }
      const card = newCard(now)
      const entry = entrySchema.parse({
        id: crypto.randomUUID(), kind: 'word', text, reading: word.reading, meaning: word.meaning,
        example: word.example, exampleMeaning: word.exampleMeaning, note: deckNote(word), source: deckSource,
        sceneIds: [...new Set(sceneIds)], starred: false, card, due: card.due, createdAt: timestamp, updatedAt: timestamp,
      })
      await database.entries.add(entry)
      undo.added.push(entry.id)
    }
    if (undo.added.length || undo.merged.length) await database.settings.put({ id: 'jlpt-undo', value: undo })
    return { added: undo.added.length, merged: undo.merged.length }
  })
}

export async function lastDeckImport(database = db) {
  const row = await database.settings.get('jlpt-undo')
  if (!row) return undefined
  const undo = row.value as DeckUndo
  return { at: undo.at, added: undo.added.length, merged: undo.merged.length }
}

/** 撤销上一次加入。已经复习过的单词保留，不丢学习记录；之后又改过的条目也不动。 */
export async function undoDeckImport(database = db) {
  return database.transaction('rw', [database.entries, database.reviewLog, database.settings], async () => {
    const row = await database.settings.get('jlpt-undo')
    if (!row) return { removed: 0, restored: 0, kept: 0 }
    const undo = row.value as DeckUndo
    let removed = 0
    let restored = 0
    let kept = 0
    for (const id of undo.added) {
      const entry = await database.entries.get(id)
      if (!entry) continue
      const reviewed = entry.card.reps > 0 || await database.reviewLog.where('entryId').equals(id).count() > 0
      if (reviewed || entry.updatedAt !== undo.at) { kept++; continue }
      await database.entries.delete(id)
      removed++
    }
    for (const before of undo.merged) {
      const entry = await database.entries.get(before.id)
      if (!entry || entry.updatedAt !== undo.at) { kept++; continue }
      await database.entries.put({ ...before, updatedAt: new Date().toISOString() })
      restored++
    }
    await database.settings.delete('jlpt-undo')
    return { removed, restored, kept }
  })
}
