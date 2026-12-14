import 'fake-indexeddb/auto'
import { readFile } from 'node:fs/promises'
import { Rating } from 'ts-fsrs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { KotobaDB } from '../src/data/db'
import { addEntry, type EntryInput } from '../src/data/entries'
import { deckNote, deckSource, importDeckWords, jlptLevels, lastDeckImport, toWord, undoDeckImport, type DeckWord } from '../src/data/jlpt-deck'
import { gradeEntry } from '../src/data/review'

let db: KotobaDB
const base: EntryInput = { text: '', reading: '', meaning: '', example: '', exampleMeaning: '', note: '', source: '', sceneIds: [] }
beforeEach(() => { db = new KotobaDB('deck-' + crypto.randomUUID()) })
afterEach(async () => { await db.delete() })

async function levelFile(level: string) {
  return JSON.parse(await readFile('public/jlpt-deck/' + level.toLowerCase() + '.json', 'utf8')) as Parameters<typeof toWord>[0][]
}

function word(id: string, text: string, extra: Partial<DeckWord> = {}): DeckWord {
  return { id, level: 'N3', text, reading: '', pos: '名', meaning: '意思' + id, example: '例' + id, exampleMeaning: '例句' + id, freq: 1, katakana: false, onomatopoeia: false, ...extra }
}

describe('JLPT 词库数据', () => {
  it('五个级别都有数据，字段完整，id 不重复', async () => {
    const ids = new Set<string>()
    let total = 0
    for (const level of jlptLevels) {
      const rows = await levelFile(level)
      expect(rows.length).toBeGreaterThan(500)
      for (const row of rows) {
        const item = toWord(row, level)
        expect(item.text && item.meaning).toBeTruthy()
        expect(item.meaning).not.toMatch(/<[a-z]/i)
        ids.add(item.id)
      }
      total += rows.length
    }
    expect(total).toBeGreaterThan(10_000)
    expect(ids.size).toBe(total)
    const n5 = (await levelFile('N5')).map(row => toWord(row, 'N5'))
    const school = n5.find(item => item.text === '高校')
    expect(school).toMatchObject({ reading: 'こうこう', meaning: '高中', freq: 0 })
    expect(deckNote(school!)).toBe('JLPT N5 · 名')
  })
})

describe('加入学习', () => {
  it('新词写入、已有的只补空字段和场景，并且可以撤销', async () => {
    const existing = await addEntry({ ...base, text: 'カイギ', sceneIds: ['s-a'] }, db)
    const result = await importDeckWords([word('1', '会計', { reading: 'かいけい' }), word('2', '会議'), word('3', '〜足'), word('1b', '会計')], ['s-b'], db)
    // 会議 与 カイギ 写法不同，作为新词；重复的 会計 只算一次。
    expect(result).toEqual({ added: 3, merged: 0 })
    const all = await db.entries.toArray()
    const kaikei = all.find(entry => entry.text === '会計')!
    expect(kaikei).toMatchObject({ reading: 'かいけい', meaning: '意思1', example: '例1', note: 'JLPT N3 · 高频 · 名', source: deckSource, sceneIds: ['s-b'], kind: 'word' })
    expect(all.some(entry => entry.text === '足')).toBe(true)
    expect((await db.entries.get(existing.id))?.sceneIds).toEqual(['s-a'])

    const merged = await importDeckWords([word('4', 'かいぎ')], ['s-c'], db)
    expect(merged).toEqual({ added: 0, merged: 1 })
    expect(await lastDeckImport(db)).toMatchObject({ added: 0, merged: 1 })
    const conference = all.find(entry => entry.text === '会議')!
    expect((await db.entries.get(conference.id))?.sceneIds).toEqual(['s-b'])

    expect(await undoDeckImport(db)).toEqual({ removed: 0, restored: 1, kept: 0 })
    expect(await db.entries.count()).toBe(4)
    expect(await lastDeckImport(db)).toBeUndefined()
  })

  it('撤销时保留已经复习过的单词', async () => {
    await importDeckWords([word('1', '会計'), word('2', '予算')], [], db)
    const [first] = await db.entries.where('text').equals('会計').toArray()
    await gradeEntry(first.id, Rating.Good, 'recognize', db)
    expect(await undoDeckImport(db)).toEqual({ removed: 1, restored: 0, kept: 1 })
    expect((await db.entries.toArray()).map(entry => entry.text)).toEqual(['会計'])
    expect(await db.reviewLog.count()).toBe(1)
  })
})
