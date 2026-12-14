import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { describe, expect, it } from 'vitest'
import { KotobaDB } from '../src/data/db'
import { convertLegacy } from '../src/data/legacy'
import { ensureDefaultScenes, listScenes } from '../src/data/scenes'

const t = '2026-10-01T00:00:00.000Z'
const reviewCard = {
  due: '2026-12-20T00:00:00.000Z', last_review: '2026-12-01T00:00:00.000Z', stability: 12.5, difficulty: 5.1,
  scheduled_days: 19, learning_steps: 0, reps: 4, lapses: 1, state: 2, elapsed_days: 3,
}
const legacyRows = {
  inbox: [
    { id: 'in-1', raw: 'お会計お願いします', source: '居酒屋', status: 'filed', createdAt: t, updatedAt: t },
    { id: 'in-2', raw: '未整理の原文', source: '', status: 'pending', createdAt: t, updatedAt: t },
  ],
  knowledge: [
    { id: 'k-1', kind: 'phrase', expression: 'お会計お願いします', original: 'すみません、お会計お願いします', kana: 'おかいけいおねがいします', ruby: [], zh: '麻烦结账', ja: '', partOfSpeech: '', collocations: [], synonyms: [], antonyms: [], restrictions: [], scenes: [], register: '', source: '居酒屋', context: '', notes: '', favorite: true, stage: 2, encounters: 2, provenance: 'manual', confirmed: true, createdAt: t, updatedAt: t },
    { id: 'k-2', kind: 'word', expression: '見直す', original: '', kana: 'みなおす', ruby: [], zh: '', ja: '', partOfSpeech: '', collocations: ['計画を見直す'], synonyms: [], antonyms: [], restrictions: [], scenes: [], register: '', source: '', context: '', notes: '', favorite: false, stage: 0, encounters: 1, provenance: 'local', confirmed: true, createdAt: t, updatedAt: t },
  ],
  meanings: [{ id: 'm-1', itemId: 'k-2', zh: '', ja: '', qualifier: '', en: 'to look again; to reexamine' }],
  examples: [{ id: 'e-1', itemId: 'k-2', ja: '計画を見直す必要がある。', zh: '需要重新审视计划。', source: '' }],
  encounters: [{ id: 'n-1', itemId: 'k-1', createdAt: t, source: '居酒屋', context: 'すみません、お会計お願いします' }],
  tags: [
    { id: 'scene:daily', dimension: 'scene', label: '日常生活', parentId: null, aliases: [] },
    { id: 'scene:restaurant', dimension: 'scene', label: '餐厅', parentId: 'scene:daily', aliases: [] },
    { id: 'scene:payment', dimension: 'scene', label: '预约与结账', parentId: 'scene:restaurant', aliases: [] },
    { id: 'domain:it', dimension: 'domain', label: 'IT', parentId: null, aliases: [] },
  ],
  knowledgeTags: [
    { id: 'kt-1', itemId: 'k-1', tagId: 'scene:payment', meaningId: null, confirmed: true, confidence: null },
    { id: 'kt-2', itemId: 'k-2', tagId: 'scene:meeting', meaningId: null, confirmed: true, confidence: 0.6 },
    { id: 'kt-3', itemId: 'k-2', tagId: 'domain:it', meaningId: null, confirmed: true, confidence: null },
  ],
  cards: [
    { id: 'c-1', itemId: 'k-1', mode: 'recall', due: reviewCard.due, updatedAt: t, scheduler: 'fsrs', schedulerVersion: 'v6', state: reviewCard },
    { id: 'c-2', itemId: 'k-1', mode: 'dictation', due: t, updatedAt: t, scheduler: 'fsrs', schedulerVersion: 'v6', state: { ...reviewCard, state: 0 } },
  ],
  reviews: [{ id: 'r-1', itemId: 'k-1', cardId: 'c-1', rating: 3, createdAt: '2026-12-01T00:00:00.000Z', snapshot: { ...reviewCard, reps: 3 } }],
}

async function createVersion6(name: string) {
  // 与旧版应用相同的表结构（Dexie v6）。
  const old = new Dexie(name)
  old.version(6).stores({
    inbox: 'id,status,createdAt,[status+createdAt]', knowledge: 'id,expression,kana,kind,stage,updatedAt,createdAt,encounters,*searchGrams',
    meanings: 'id,itemId,*searchGrams', readings: 'id,itemId,kana', examples: 'id,itemId,*searchGrams', tags: 'id,[dimension+label],parentId',
    knowledgeTags: 'id,itemId,tagId,meaningId,[itemId+tagId]', relations: 'id,itemId,targetId', encounters: 'id,itemId,createdAt,*searchGrams',
    cards: 'id,itemId,due,mode,[itemId+mode],[mode+due],[mode+state.state+due]', reviews: 'id,itemId,cardId,createdAt', exercises: 'id,itemId',
    attempts: 'id,itemId,exerciseId,createdAt', mistakes: 'id,itemId,attemptId,createdAt,category,[category+createdAt]', usages: 'id,itemId,createdAt',
    sessions: 'id,updatedAt', settings: 'id', imports: 'id,createdAt',
  })
  await old.open()
  for (const [table, rows] of Object.entries(legacyRows)) await old.table(table).bulkAdd(rows)
  old.close()
}

describe('旧版数据迁移', () => {
  it('升级数据库时转换为场景和表达，保留学习进度，旧表原样保留', async () => {
    const name = 'migrate-' + crypto.randomUUID()
    await createVersion6(name)
    const db = new KotobaDB(name)
    try {
      await db.open()
      const entries = await db.entries.toArray()
      expect(entries).toHaveLength(2)
      const pay = entries.find(entry => entry.id === 'k-1')!
      expect(pay).toMatchObject({ text: 'お会計お願いします', meaning: '麻烦结账', reading: 'おかいけいおねがいします', kind: 'phrase', starred: true, example: 'すみません、お会計お願いします', sceneIds: ['scene-scene:restaurant'] })
      expect(pay.card).toMatchObject({ stability: 12.5, reps: 4, lapses: 1, state: 2 })
      expect(pay.due).toBe(reviewCard.due)
      const word = entries.find(entry => entry.id === 'k-2')!
      // 英文义项不再导入，没有中文的词留空待补。
      expect(word.meaning).toBe('')
      expect(word.note).not.toContain('reexamine')
      expect(word.example).toBe('計画を見直す必要がある。')
      expect(word.exampleMeaning).toBe('需要重新审视计划。')
      expect(word.note).toContain('搭配：計画を見直す')
      expect(word.sceneIds).toEqual(['scene-scene:meeting'])
      expect(word.card.state).toBe(0)

      const scenes = await db.scenes.toArray()
      expect(scenes.map(scene => [scene.name, scene.group]).sort()).toEqual([['商务会议', '职场'], ['餐厅', '生活']])
      const logs = await db.reviewLog.toArray()
      expect(logs).toEqual([expect.objectContaining({ id: 'r-1', entryId: 'k-1', rating: 3, mode: 'legacy' })])
      expect(logs[0].before.reps).toBe(3)

      // 旧表不删除、不修改。
      expect(await db.table('knowledge').count()).toBe(2)
      expect(await db.table('cards').count()).toBe(2)
      expect(await db.inbox.count()).toBe(2)
      expect((await db.settings.get('legacy-migration'))?.value).toMatchObject({ entries: 2, scenes: 2, reviews: 1, skipped: 0 })

      // 默认场景与迁移来的场景共用 ID，不会出现两个「餐厅」。
      await ensureDefaultScenes(db)
      const after = await listScenes(db)
      expect(after.filter(scene => scene.id === 'scene-scene:restaurant')).toHaveLength(1)
      expect(after.filter(scene => scene.name === '餐厅')).toHaveLength(1)
      expect(after.length).toBeGreaterThan(10)
      await ensureDefaultScenes(db)
      expect(await db.scenes.count()).toBe(after.length)
    } finally {
      db.close()
      await Dexie.delete(name)
    }
  })

  it('新用户直接得到空词库和默认场景', async () => {
    const db = new KotobaDB('fresh-' + crypto.randomUUID())
    try {
      await ensureDefaultScenes(db)
      expect(await db.entries.count()).toBe(0)
      const scenes = await listScenes(db)
      expect(scenes.map(scene => scene.group)).toContain('职场')
      await db.scenes.delete(scenes[0].id)
      await ensureDefaultScenes(db)
      expect(await db.scenes.count()).toBe(scenes.length - 1)
    } finally { await db.delete() }
  })

  it('缺少日语的旧记录被跳过并计数；日期损坏的记录改用迁移时间保留', () => {
    const now = new Date('2026-12-14T00:00:00.000Z')
    const result = convertLegacy({ knowledge: [{ id: 'x' }, { id: 'y', expression: '大丈夫', createdAt: 'not-a-date' }] }, now)
    expect(result.skipped).toBe(1)
    expect(result.entries).toEqual([expect.objectContaining({ id: 'y', text: '大丈夫', createdAt: now.toISOString() })])
  })
})
