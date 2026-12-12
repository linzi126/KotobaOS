import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { capture, KotobaDB } from '../src/data/db'
import { exportBackup, parseBackup, restoreBackup } from '../src/data/backup'

let source: KotobaDB
let target: KotobaDB

beforeEach(() => {
  source = new KotobaDB('test-source')
  target = new KotobaDB('test-target')
})
afterEach(async () => { await source.delete(); await target.delete() })

describe('本地数据与备份', () => {
  it('原样保留多行文本，关闭后仍可读取', async () => {
    const id = await capture('  差し支えない\n踏まえる  ', '  工作  ', source)
    source.close()
    await source.open()
    expect(await source.inbox.get(id)).toMatchObject({
      raw: '  差し支えない\n踏まえる  ', source: '工作', status: 'pending',
    })
  })

  it('恢复全部表并保留历史，重复导入幂等', async () => {
    await capture('設計', '', source)
    await source.table('settings').add({ id: 'retention', value: 0.9 })
    const now = new Date().toISOString()
    await source.knowledge.add({
      id: 'item', kind: 'word', expression: '設計', original: '設計', kana: 'せっけい',
      ruby: [], zh: '设计', ja: '', partOfSpeech: '名詞', collocations: [], synonyms: [],
      antonyms: [], restrictions: [], scenes: [], register: '', source: '', context: '',
      notes: '', favorite: false, stage: 1, encounters: 1, provenance: 'manual',
      confirmed: true, createdAt: now, updatedAt: now,
    })
    await source.table('cards').add({
      id: 'card', itemId: 'item', mode: 'recall', due: now, updatedAt: now,
      scheduler: 'fsrs', schedulerVersion: 'test-fixture', state: { reps: 1 },
    })
    await source.table('reviews').add({
      id: 'review', itemId: 'item', cardId: 'card', createdAt: now, rating: 3, snapshot: { reps: 1 },
    })
    const backup = await exportBackup(source)
    expect(await restoreBackup(backup, target)).toEqual({ added: 5, identical: 0 })
    expect((await exportBackup(target)).tables).toEqual(backup.tables)
    expect(await restoreBackup(backup, target)).toEqual({ added: 0, identical: 5 })
  })

  it('拒绝未知版本、重复 ID、无效关联和空白收录', async () => {
    await expect(capture('  ', '', source)).rejects.toThrow('请输入')
    const itemId = await capture('働く', '', source)
    const backup = await exportBackup(source)
    expect(() => parseBackup({ ...backup, version: 99 })).toThrow()
    expect(() => parseBackup({
      ...backup, tables: { ...backup.tables, inbox: [...backup.tables.inbox, ...backup.tables.inbox] },
    })).toThrow('重复 ID')
    expect(() => parseBackup({
      ...backup, tables: { ...backup.tables, meanings: [{ id: 'orphan', itemId, zh: '', ja: '', qualifier: '' }] },
    })).toThrow('无效关联')
    expect(await target.inbox.count()).toBe(0)
  })

  it('后续表冲突时回滚前面已插入的原文', async () => {
    await capture('設計', '', source)
    await source.table('settings').add({ id: 'retention', value: 0.9 })
    await target.table('settings').add({ id: 'retention', value: 0.8 })
    await expect(restoreBackup(await exportBackup(source), target)).rejects.toThrow('合并已取消')
    expect(await target.inbox.count()).toBe(0)
    expect(await target.table('settings').get('retention')).toEqual({ id: 'retention', value: 0.8 })
  })

  it('升级 v1 到 v2 后保留数据，并能查询新增复合索引', async () => {
    const old = new Dexie('test-source')
    old.version(1).stores({ inbox: 'id,status,createdAt' })
    const createdAt = '2026-12-11T00:00:00.000Z'
    await old.table('inbox').add({ id: 'old', raw: '見直す', source: '', status: 'pending', createdAt, updatedAt: createdAt })
    old.close()
    const row = await source.inbox.where('[status+createdAt]').equals(['pending', createdAt]).first()
    expect(row?.raw).toBe('見直す')
  })
  it('旧错题使用 v4 新索引查询，原因和原始引用保持', async () => {
    const old = new Dexie('test-source')
    old.version(3).stores({ mistakes: 'id,itemId,attemptId,createdAt' })
    const createdAt = '2026-12-11T00:00:00.000Z'
    const row = { id: 'old-mistake', itemId: 'item', attemptId: 'attempt', category: '听写错误', reason: '长音', retestIds: [], createdAt }
    await old.table('mistakes').add(row)
    old.close()
    expect(await source.table('mistakes').where('[category+createdAt]').equals(['听写错误', createdAt]).first()).toEqual(row)
  })

})
