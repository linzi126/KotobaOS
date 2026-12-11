import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { capture, KotobaDB } from '../src/data/db'
import { confirmCandidates, draft, importRawFile, parseRawFile } from '../src/data/organize'
import { parseCandidates } from '../src/data/ai'

let database: KotobaDB
beforeEach(() => { database = new KotobaDB('test-organize') })
afterEach(async () => { await database.delete() })

describe('原文整理与入库', () => {
  it('按规则分类并按选择入库，保留原文与标签层级', async () => {
    const inboxId = await capture('切り戻す\n〜と相まって', '工作会议', database)
    const first = draft('切り戻す', inboxId, '工作会议')
    expect(first.tags).toContain('系统运维')
    expect(draft('〜と相まって', inboxId, '').kind).toBe('grammar')
    const [itemId] = await confirmCandidates(inboxId, [{ candidate: first }], 'local', database)
    expect((await database.inbox.get(inboxId))?.status).toBe('filed')
    expect((await database.knowledge.get(itemId))?.original).toBe('切り戻す\n〜と相まって')
    expect(await database.table('tags').get('domain:ops')).toMatchObject({ parentId: 'domain:it' })
    expect(await database.knowledge.count()).toBe(1)
  })

  it('明确选择才记录再次遇见，同形异义可独立保存', async () => {
    const first = await capture('橋', '会话', database)
    const [id] = await confirmCandidates(first, [{ candidate: { ...draft('橋', first, ''), kana: 'はし' } }], 'manual', database)
    const second = await capture('橋', '新闻', database)
    await confirmCandidates(second, [{ candidate: draft('橋', second, ''), mergeId: id }], 'local', database)
    const third = await capture('橋', '专名', database)
    await confirmCandidates(third, [{ candidate: { ...draft('橋', third, ''), kana: 'ばし' } }], 'manual', database)
    expect(await database.knowledge.count()).toBe(2)
    expect((await database.knowledge.get(id))?.encounters).toBe(2)
    expect(await database.table('encounters').where('itemId').equals(id).count()).toBe(2)
  })

  it('逐行或带引号 CSV 可预览，坏文件及事务中途失败不会写入', async () => {
    const source = { name: 'work.csv', text: async () => 'raw,source\n"運用、保守",仕事\n' }
    const rows = await parseRawFile(source)
    expect(rows).toEqual([{ raw: '運用、保守', source: '仕事' }])
    expect(await database.inbox.count()).toBe(0)
    await importRawFile(source.name, rows, database)
    await expect(parseRawFile({ name: 'bad.csv', text: async () => 'missing\nvalue' })).rejects.toThrow('raw')
    const entry = await database.inbox.toCollection().first()
    const candidate = draft(entry!.raw, entry!.id, entry!.source)
    await expect(confirmCandidates(entry!.id, [{ candidate }, { candidate, mergeId: 'missing' }], 'local', database)).rejects.toThrow()
    expect(await database.knowledge.count()).toBe(0)
    expect((await database.inbox.get(entry!.id))?.status).toBe('pending')
  })

  it('严格校验 AI 结构和原文引用', () => {
    const value = { schemaVersion: 1, items: [draft('にほかならない', 'a', '')] }
    expect(parseCandidates(JSON.stringify(value), 'a')).toHaveLength(1)
    expect(() => parseCandidates(JSON.stringify(value), 'other')).toThrow('关联')
    expect(() => parseCandidates(JSON.stringify({ ...value, extra: true }), 'a')).toThrow('无效')
  })
})
