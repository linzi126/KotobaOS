import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { guessScenes } from '../src/data/auto-scene'
import { KotobaDB } from '../src/data/db'
import { addEntry, collectDrafts, undoCollection, emptyForm, parseBatch } from '../src/data/entries'
import { canonical } from '../src/data/backup'
import { prepareMany, prepareOne } from '../src/data/prepare'
import { within } from '../src/data/within'
import { ensureDefaultScenes, listScenes } from '../src/data/scenes'

let db: KotobaDB
beforeEach(async () => { db = new KotobaDB('prepare-' + crypto.randomUUID()); await ensureDefaultScenes(db) })
afterEach(async () => { await db.delete() })

describe('自动整理（离线）', () => {
  it('按用语推测场景，推测不到时用上次的场景', async () => {
    const scenes = await listScenes(db)
    const ids = new Set(scenes.map(scene => scene.id))
    expect(guessScenes('お会計お願いします', ids)).toEqual(['scene-scene:restaurant'])
    expect(guessScenes('議事録を共有します', ids)).toEqual(['scene-scene:meeting'])
    expect(guessScenes('取り急ぎご確認ください', ids)).toEqual(['scene-scene:mail'])
    const draft = await prepareOne({ text: '  お会計お願いします。 ', meaning: '' }, { scenes, fallbackScenes: ['scene-scene:bank'], source: '' })
    expect(draft.value).toMatchObject({ text: 'お会計お願いします。', kind: 'sentence', sceneIds: ['scene-scene:restaurant'] })
    expect(draft.ai).toBe('off')
    const other = await prepareOne({ text: 'なるほど', meaning: '原来如此' }, { scenes, fallbackScenes: ['scene-scene:bank', 'gone'], source: '' })
    expect(other.value).toMatchObject({ sceneIds: ['scene-scene:bank'], meaning: '原来如此', kind: 'word' })
  })

  it('多行按原顺序整理；确认已有表达时合并场景而不新增', async () => {
    const scenes = await listScenes(db)
    const existing = await addEntry({ ...emptyForm(['scene-scene:social']), text: 'お疲れ様です', meaning: '辛苦了' }, db)
    const drafts: string[] = []
    await prepareMany(parseBatch('見直す\nお疲れ様です\n見直す\n取り急ぎ｜先简单回复'), { scenes, fallbackScenes: [], source: '' }, (draft, index) => { drafts[index] = draft.value.text })
    expect(drafts).toEqual(['見直す', 'お疲れ様です', '取り急ぎ'])

    const draft = await prepareOne({ text: 'お疲れ様です', meaning: '' }, { scenes, fallbackScenes: [], source: '' })
    const [result] = await collectDrafts([{ ...draft.value, sceneIds: ['scene-scene:colleague'], note: '同事之间' }], db)
    expect(result.status).toBe('updated')
    expect(await db.entries.count()).toBe(1)
    expect(await db.entries.get(existing.id)).toMatchObject({ meaning: '辛苦了', note: '同事之间', sceneIds: ['scene-scene:social', 'scene-scene:colleague'] })
  })
})

describe('不重复、不卡住', () => {
  it('同一个词的两张确认卡连着确认，词库里只有一条', async () => {
    const value = { ...emptyForm(), text: '予約', meaning: '预约' }
    const results = await Promise.all([collectDrafts([value], db), collectDrafts([{ ...value, text: ' 予約 ', note: '第二张' }], db)])
    expect(results.flat().map(result => result.status)).toEqual(['added', 'updated'])
    expect(await db.entries.toArray()).toMatchObject([{ text: '予約', note: '第二张' }])
  })
  it('重复收录无变化不改时间，不能把别的例句译文配给原句，批量可撤回', async () => {
    const value = { ...emptyForm(), text: 'コーヒー', meaning: '咖啡', example: 'コーヒーを飲む。' }
    const old = await addEntry(value, db)
    const [unchanged] = await collectDrafts([{ ...value, text: ' こーひー ', example: 'コーヒーは苦い。', exampleMeaning: '咖啡很苦。' }], db)
    expect(unchanged.status).toBe('existing')
    expect(unchanged.entry).toEqual(old)
    const results = await collectDrafts([{ ...value, note: '饮料' }, { ...emptyForm(), text: '紅茶' }], db)
    expect(results.map(result => result.status)).toEqual(['updated', 'added'])
    await undoCollection(results, db)
    expect(await db.entries.toArray()).toMatchObject([{ id: old.id, note: '', card: old.card }])
  })
  it('批量收录一条失败时整批回滚，撤销不会覆盖后续编辑', async () => {
    const value = { ...emptyForm(), text: '予約' }
    await expect(collectDrafts([value, { ...value, text: 'あ'.repeat(501) }], db)).rejects.toThrow()
    expect(await db.entries.count()).toBe(0)
    const results = await collectDrafts([value], db)
    await db.entries.update(results[0].entry.id, { meaning: '预约' })
    await expect(undoCollection(results, db)).rejects.toThrow('无法撤销')
    expect(await db.entries.count()).toBe(1)
  })
  it('等不到结果时用备用值，不会一直等', async () => {
    let late = false
    expect(await within(new Promise(() => undefined), 20, '备用', () => { late = true })).toBe('备用')
    expect(late).toBe(true)
    expect(await within(Promise.resolve('结果'), 20, '备用')).toBe('结果')
    expect(await within(Promise.reject(new Error('失败')), 20, '备用')).toBe('备用')
  })
  it('比较记录用的文本和以前完全一样，升级后不会误报有改动', () => {
    const before = (row: object) => JSON.stringify(row, (_key, value: unknown) => value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))) : value)
    const ids = Object.fromEntries(Array.from({ length: 60 }, () => [crypto.randomUUID(), '2026-12-01']))
    const row = { updatedAt: 'b', id: 'x', card: { last_review: null, learning_steps: 0, due: 'a', state: 2 }, sceneIds: ['b', 'a'], exampleMeaning: '', example: '', legacy: undefined, deleted: ids, list: [{ b: 1, a: [2, { d: 1, c: 2 }] }] }
    expect(canonical(row)).toBe(before(row))
    expect(canonical({ rows: [row, row] })).toBe(before({ rows: [row, row] }))
  })
})

describe('JLPT 离线词典数据', () => {
  it('分桶文件与查询使用相同的哈希规则', async () => {
    const { readFile } = await import('node:fs/promises')
    const { dictionaryBucket } = await import('../src/data/dictionary')
    const { normalized } = await import('../src/data/search-keys')
    const key = normalized('会計')
    const file = JSON.parse(await readFile('public/jlpt/jlpt-' + String(dictionaryBucket(key)).padStart(2, '0') + '.json', 'utf8'))
    expect(file[key][0].slice(0, 3)).toEqual(['かいけい', '会计；会计学', 'N3'])
  })

  it('JMdict 分桶只保留日语写法和假名读音，没有英文', async () => {
    const { readFile } = await import('node:fs/promises')
    const { dictionaryBucket } = await import('../src/data/dictionary')
    const { normalized } = await import('../src/data/search-keys')
    const key = normalized('会計')
    const file: Record<string, unknown> = JSON.parse(await readFile('public/dictionary/common-' + String(dictionaryBucket(key)).padStart(2, '0') + '.json', 'utf8'))
    expect(file[key]).toEqual(['かいけい'])
    for (const readings of Object.values(file)) {
      expect(Array.isArray(readings)).toBe(true)
      for (const reading of readings as unknown[]) expect(reading).toMatch(/^[\p{Script=Hiragana}\p{Script=Katakana}ー・\s]+$/u)
    }
  })
})
