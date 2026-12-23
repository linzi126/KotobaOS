import 'fake-indexeddb/auto'
import { Rating } from 'ts-fsrs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { KotobaDB } from '../src/data/db'
import {
  addBatch, addEntry, applyMeanings, dropEnglish, undoDropEnglish, deleteEntry, filterEntries, findSame, guessKind, needsMeaning, parseBatch, undoMeanings, updateEntry, type EntryInput,
} from '../src/data/entries'
import { gradeEntry } from '../src/data/review'
import { deleteScene, saveScene, sceneStats } from '../src/data/scenes'

let db: KotobaDB
const base: EntryInput = { text: '', reading: '', meaning: '', example: '', exampleMeaning: '', note: '', source: '', sceneIds: [] }
beforeEach(() => { db = new KotobaDB('entries-' + crypto.randomUUID()) })
afterEach(async () => { await db.delete() })

describe('收录', () => {
  it('判断类型，查重不区分平假名片假名和多余空格', async () => {
    expect(guessKind('見直す')).toBe('word')
    expect(guessKind('お手数ですが')).toBe('word')
    expect(guessKind('ご確認 お願いします')).toBe('phrase')
    expect(guessKind('お会計お願いします。')).toBe('sentence')
    await addEntry({ ...base, text: 'ありがとう' }, db)
    expect(await findSame('  アリガトウ ', db)).toHaveLength(1)
    expect(await findSame('ありがとう', db)).toHaveLength(1)
    expect(await findSame('どうも', db)).toHaveLength(0)
  })

  it('批量粘贴：解析分隔符、去重，已有的表达只补场景', async () => {
    const items = parseBatch('見直す｜重新审视\nお会計お願いします = 麻烦结账\n取り急ぎ\t先简单回复\n\n見直す\n議事録')
    expect(items).toEqual([
      { text: '見直す', meaning: '重新审视' },
      { text: 'お会計お願いします', meaning: '麻烦结账' },
      { text: '取り急ぎ', meaning: '先简单回复' },
      { text: '議事録', meaning: '' },
    ])
    const existing = await addEntry({ ...base, text: '議事録', sceneIds: ['s-a'] }, db)
    const result = await addBatch(items, ['s-b'], '测试', db)
    expect(result).toEqual({ added: 3, merged: 1 })
    expect((await db.entries.get(existing.id))?.sceneIds).toEqual(['s-a', 's-b'])
    expect(await db.entries.count()).toBe(4)
  })

  it('编辑保留学习进度；删除同时移除复习记录', async () => {
    const entry = await addEntry({ ...base, text: '見直す' }, db)
    await gradeEntry(entry.id, Rating.Good, 'recognize', db)
    const before = (await db.entries.get(entry.id))!
    const updated = await updateEntry(entry.id, { ...base, text: '見直す', meaning: '重新审视', kind: 'word' }, db)
    expect(updated.meaning).toBe('重新审视')
    expect(updated.card).toEqual(before.card)
    await deleteEntry(entry.id, db)
    expect(await db.entries.count()).toBe(0)
    expect(await db.reviewLog.count()).toBe(0)
  })
})

describe('场景', () => {
  it('同名场景被拒绝；删除场景只解除关联，表达保留；统计按场景汇总', async () => {
    const scene = await saveScene({ name: '美容院', icon: '💇', group: '生活' }, db)
    await expect(saveScene({ name: '美容院', icon: '', group: '生活' }, db)).rejects.toThrow('同名')
    const entry = await addEntry({ ...base, text: '短めでお願いします', sceneIds: [scene.id] }, db)
    await addEntry({ ...base, text: '未分类の言葉' }, db)
    const stats = sceneStats(await db.entries.toArray())
    expect(stats.get(scene.id)?.total).toBe(1)
    expect(stats.get('')?.total).toBe(1)
    await deleteScene(scene.id, db)
    expect((await db.entries.get(entry.id))?.sceneIds).toEqual([])
    expect(await db.scenes.count()).toBe(0)
  })

  it('检索覆盖日语、读音、中文和原句，并可按场景、类型筛选', async () => {
    await addEntry({ ...base, text: '会計', reading: 'かいけい', meaning: '结账', sceneIds: ['s-food'] }, db)
    await addEntry({ ...base, text: '議事録', reading: 'ぎじろく', meaning: '会议记录', example: '議事録を共有します。', sceneIds: ['s-work'] }, db)
    const all = await db.entries.toArray()
    expect(filterEntries(all, { query: 'カイケイ' }).map(entry => entry.text)).toEqual(['会計'])
    expect(filterEntries(all, { query: '共有' }).map(entry => entry.text)).toEqual(['議事録'])
    expect(filterEntries(all, { query: '记录' })).toHaveLength(1)
    expect(filterEntries(all, { sceneId: 's-food' })).toHaveLength(1)
    expect(filterEntries(all, { sceneId: '-' })).toHaveLength(0)
    expect(filterEntries(all, { mastery: 'new' })).toHaveLength(2)
  })
})

describe('批量补中文', () => {
  it('写入核对过的意思，可以撤销', async () => {
    const entry = await addEntry({ ...base, text: '見直す', meaning: '（英）to reexamine' }, db)
    expect(needsMeaning(entry)).toBe(true)
    expect(await applyMeanings([{ id: entry.id, meaning: '重新审视', reading: 'みなおす' }], db)).toBe(1)
    const written = (await db.entries.get(entry.id))!
    expect(written).toMatchObject({ meaning: '重新审视', reading: 'みなおす', note: '' })
    expect(await undoMeanings(db)).toBe(1)
    expect((await db.entries.get(entry.id))).toMatchObject({ meaning: '（英）to reexamine', reading: '', note: '' })
    expect(await undoMeanings(db)).toBe(0)
  })

  it('去掉旧版留下的英文意思和备注里的英文行，只运行一次，可以撤销', async () => {
    const english = await addEntry({ ...base, text: '記入', meaning: '（英）writing; entry (e.g. to a form)', note: '搭配：用紙に記入\n英：writing; entry' }, db)
    const chinese = await addEntry({ ...base, text: '会計', meaning: '结账', note: '英：bill\n常用' }, db)
    const clean = await addEntry({ ...base, text: '見直す', meaning: '重新审视', note: '工作常用' }, db)
    expect(await dropEnglish(db)).toBe(2)
    expect(await db.entries.get(english.id)).toMatchObject({ meaning: '', note: '搭配：用紙に記入' })
    expect(await db.entries.get(chinese.id)).toMatchObject({ meaning: '结账', note: '常用' })
    expect((await db.entries.get(clean.id))?.updatedAt).toBe(clean.updatedAt)
    expect(needsMeaning((await db.entries.get(english.id))!)).toBe(true)
    // 第二次启动不再处理。
    await addEntry({ ...base, text: '後', meaning: '（英）after' }, db)
    expect(await dropEnglish(db)).toBe(0)
    expect(await undoDropEnglish(db)).toBe(2)
    expect(await db.entries.get(english.id)).toMatchObject({ meaning: '（英）writing; entry (e.g. to a form)', note: '搭配：用紙に記入\n英：writing; entry' })
    expect(await undoDropEnglish(db)).toBe(0)
  })
})

describe('设置', () => {
  it('偏好设置（含场景数组）可以写入并重新读取', async () => {
    const { loadPreferences, preferences, savePreferences } = await import('../src/data/settings')
    await db.settings.put({ id: 'preferences', value: { speech: 'google' } })
    await savePreferences({ dailyNew: 3, lastSceneIds: ['s-a', 's-b'] }, db)
    Object.assign(preferences, { dailyNew: 10, lastSceneIds: [] })
    await loadPreferences(db)
    // 没有读到已保存的设置就修改，也不丢其他设置。
    expect(preferences.speech).toBe('google')
    expect(preferences.dailyNew).toBe(3)
    expect(preferences.lastSceneIds).toEqual(['s-a', 's-b'])
  })
})
