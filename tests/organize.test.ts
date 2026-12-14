import 'fake-indexeddb/auto'
import { assignTag, editSelectedKnowledge, itemsWithTags, listTags, mergeCustomTag, saveCustomTag, tagScope } from '../src/data/tags'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { capture, KotobaDB } from '../src/data/db'
import { confirmCandidates, draft, importRawFile, matchKnowledge, parseRawFile } from '../src/data/organize'
import { quickPrepare } from '../src/data/quick-prepare'
import { parseCandidates } from '../src/data/ai'
import { failPreparation, loadPreparation, savePreparation, startPreparation } from '../src/data/inbox-draft'
import { exportBackup, restoreBackup } from '../src/data/backup'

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

  it('候选草稿随备份恢复，正式入库后清除草稿并保留原文', async () => {
    const id = await capture('切り戻した', '工作', database)
    const preparation = {
      provenance: 'local' as const,
      rows: [{ candidate: draft('切り戻す', id, '工作'), selected: true, mergeId: '', surface: '切り戻し' }],
    }
    await savePreparation(id, preparation, database)
    expect((await database.inbox.get(id))?.status).toBe('review')
    expect(await loadPreparation(id, database)).toEqual(preparation)
    expect(await database.knowledge.count()).toBe(0)
    const other = new KotobaDB('test-prepare-restored')
    try {
      await restoreBackup(await exportBackup(database), other)
      const prepared = await loadPreparation(id, other)
      expect(prepared).toEqual(preparation)
      await confirmCandidates(id, prepared!.rows.map(row => ({ candidate: row.candidate })), 'local', other)
      expect(await loadPreparation(id, other)).toBeUndefined()
      expect(await other.inbox.get(id)).toMatchObject({ status: 'filed', raw: '切り戻した' })
    } finally { await other.delete() }
  })

  it('严格校验 AI 结构和原文引用', () => {
    const value = { schemaVersion: 1, items: [{
      inboxId: 'a', expression: 'にほかならない', kind: 'grammar', kana: null, meanings: [], tags: [], examples: [],
    }] }
    expect(parseCandidates(JSON.stringify(value), 'a')).toHaveLength(1)
    expect(() => parseCandidates(JSON.stringify(value), 'other')).toThrow('关联')
    expect(() => parseCandidates(JSON.stringify({ ...value, extra: true }), 'a')).toThrow('无效')
  })
})


it('自定义分层标签支持词义关联与事务合并', async () => {
  const inboxId = await capture('お通し', '工作', database)
  const [itemId] = await confirmCandidates(inboxId, [{ candidate: { ...draft('お通し', inboxId, '工作'), meanings: [{ zh: '餐前小菜', ja: '', qualifier: '' }] } }], 'manual', database)
  const meaning = await database.table('meanings').where('itemId').equals(itemId).first()
  const source = await saveCustomTag({ label: '餐前小菜', dimension: 'scene', parentId: 'scene:restaurant' }, database)
  const child = await saveCustomTag({ label: '季节小菜', dimension: 'scene', parentId: source }, database)
  await expect(saveCustomTag({ id: source, label: '餐前小菜', dimension: 'scene', parentId: child }, database)).rejects.toThrow('循环')
  await assignTag(itemId, source, meaning.id, true, database)
  await assignTag(itemId, child, meaning.id, true, database)
  const scope = tagScope('scene:restaurant', await listTags(database))
  expect(scope).toEqual(expect.arrayContaining(['scene:restaurant', source, child]))
  expect(await itemsWithTags(scope, database)).toEqual(new Set([itemId]))
  await expect(mergeCustomTag(source, child, database)).rejects.toThrow('下级')
  await mergeCustomTag(source, 'scene:restaurant', database)
  expect(await database.table('tags').get(source)).toBeUndefined()
  expect(await database.table('tags').get(child)).toMatchObject({ parentId: 'scene:restaurant' })
  expect(await database.table('tags').get('scene:restaurant')).toMatchObject({ aliases: expect.arrayContaining(['餐前小菜']) })
  expect(await database.table('knowledgeTags').where('meaningId').equals(meaning.id).toArray()).toEqual(expect.arrayContaining([expect.objectContaining({ tagId: 'scene:restaurant', confirmed: true })]))
})


it('分析状态关联单次处理，失败时保留已保存草稿', async () => {
  const id = await capture('納期を守る', '', database)
  const stale = await startPreparation(id, database)
  const current = await startPreparation(id, database)
  await failPreparation(id, stale, database)
  expect((await database.inbox.get(id))?.status).toBe('processing')
  await failPreparation(id, current, database)
  expect((await database.inbox.get(id))?.status).toBe('failed')
  const token = await startPreparation(id, database)
  await savePreparation(id, { provenance: 'local', rows: [{ candidate: draft('納期', id, ''), selected: true, mergeId: '' }] }, database, token)
  await failPreparation(id, await startPreparation(id, database), database)
  expect((await database.inbox.get(id))?.status).toBe('review')
  expect((await loadPreparation(id, database))?.rows[0].candidate.expression).toBe('納期')
})


it('自动标签记录规则置信度并保持人工确认', async () => {
  const id = await capture('住民票を提出する', 'Yahooニュース', database)
  const candidate = draft('住民票を提出する', id, 'Yahooニュース')
  expect(candidate.tags).toEqual(expect.arrayContaining(['行政手续', 'Yahoo新闻']))
  const [itemId] = await confirmCandidates(id, [{ candidate }], 'local', database)
  const links = await database.table('knowledgeTags').where('itemId').equals(itemId).toArray()
  expect(links).toEqual(expect.arrayContaining([expect.objectContaining({ tagId: 'scene:government', confidence: .7, confirmed: true })]))
  expect(candidate.tags).not.toContain('高频')
})


it('只在读音和词义兼容时允许合并不同表记', async () => {
  const first = await capture('引越し', '', database)
  const second = await capture('引っ越し', '', database)
  const [itemId] = await confirmCandidates(first, [{ candidate: {
    ...draft('引越し', first, ''), kana: 'ひっこし', meanings: [{ zh: '搬家', ja: '', qualifier: '' }],
  } }], 'manual', database)
  const candidate = { ...draft('引っ越し', second, ''), kana: 'ひっこし' }
  expect(await matchKnowledge(candidate, database)).toMatchObject([{ item: { id: itemId }, mergeable: false }])
  await expect(confirmCandidates(second, [{ candidate, mergeId: itemId }], 'manual', database)).rejects.toThrow('词义证据')
  candidate.meanings = [{ zh: '搬家', ja: '', qualifier: '' }]
  expect(await matchKnowledge(candidate, database)).toMatchObject([{ item: { id: itemId }, mergeable: true }])
  expect(await confirmCandidates(second, [{ candidate, mergeId: itemId }], 'manual', database)).toEqual([itemId])
  expect(await database.knowledge.count()).toBe(1)
  expect(await database.table('encounters').where('itemId').equals(itemId).count()).toBe(2)
})


it('自动整理只带入单一词典候选，保留多读音、查词失败和未确认原文', async () => {
  const raw = '学校\n人気\n調査\n学校'
  const source = '学习'
  const id = await capture(raw, source, database)
  const result = await quickPrepare({ id, raw, source }, database, async expression => {
    if (expression === '学校') return [['school', 'がっこう', ['school']]]
    if (expression === '人気') return [['popular', 'にんき', ['popularity']], ['presence', 'ひとけ', ['sign of life']]]
    throw new Error('词典分片不可用')
  })
  expect(result.dictionaryUnavailable).toBe(true)
  expect(await database.knowledge.count()).toBe(0)
  expect(await database.inbox.get(id)).toMatchObject({ raw, status: 'review' })
  const stored = await loadPreparation(id, database)
  expect(stored?.rows.map(row => row.candidate.expression)).toEqual(['学校', '人気', '調査'])
  expect(stored?.rows[0].candidate).toMatchObject({ kana: 'がっこう', meanings: [{ en: 'school', dictionaryId: 'school' }] })
  expect(stored?.rows[1].candidate).toMatchObject({ kana: null, meanings: [] })
  expect(stored?.rows[2].candidate.meanings).toEqual([])
})


it('批量添加词条级标签和收藏，重复提交保留唯一关联，失效项使改动回滚', async () => {
  const inboxId = await capture('学校\n運用', '', database)
  const selected = ['学校', '運用'].map(expression => ({ candidate: draft(expression, inboxId, '') }))
  const ids = await confirmCandidates(inboxId, selected, 'manual', database)
  await expect(editSelectedKnowledge([...ids, 'missing'], { tagId: 'domain:it', favorite: true }, database)).rejects.toThrow('不存在')
  expect(await itemsWithTags(['domain:it'], database)).toEqual(new Set())
  expect((await database.knowledge.get(ids[0]))?.favorite).toBe(false)
  await expect(editSelectedKnowledge([...ids, ids[0]], { tagId: 'domain:it', favorite: true }, database)).resolves.toBe(2)
  await editSelectedKnowledge(ids, { tagId: 'domain:it' }, database)
  expect(await database.table('knowledgeTags').where('tagId').equals('domain:it').count()).toBe(2)
  await editSelectedKnowledge([ids[1]], { favorite: false }, database)
  expect((await database.knowledge.bulkGet(ids)).map(item => item?.favorite)).toEqual([true, false])
})

it('批量移除词条标签时保留同名词义标签，标签无效时不修改收藏', async () => {
  const inboxId = await capture('運用', '', database)
  const candidate = { ...draft('運用', inboxId, ''), meanings: [{ zh: '系统维护', ja: '', qualifier: '' }] }
  const [id] = await confirmCandidates(inboxId, [{ candidate }], 'manual', database)
  const meaning = await database.table('meanings').where('itemId').equals(id).first()
  await assignTag(id, 'domain:it', meaning.id, true, database)
  await editSelectedKnowledge([id], { tagId: 'domain:it' }, database)
  await expect(editSelectedKnowledge([id], { removeTagId: 'missing', favorite: true }, database)).rejects.toThrow('标签已不存在')
  await expect(editSelectedKnowledge([id], { tagId: 'domain:it', removeTagId: 'domain:it' }, database)).rejects.toThrow('不同标签')
  expect((await database.knowledge.get(id))?.favorite).toBe(false)
  await editSelectedKnowledge([id], { tagId: 'scene:work', removeTagId: 'domain:it', favorite: true }, database)
  expect(await database.table('knowledgeTags').where('[itemId+tagId]').equals([id, 'domain:it']).toArray())
    .toEqual([expect.objectContaining({ meaningId: meaning.id })])
  expect(await itemsWithTags(['scene:work'], database)).toEqual(new Set([id]))
  expect((await database.knowledge.get(id))?.favorite).toBe(true)
})
