import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { guessScenes } from '../src/data/auto-scene'
import { KotobaDB } from '../src/data/db'
import { addEntry, confirmDraft, emptyForm } from '../src/data/entries'
import { prepareMany, prepareOne } from '../src/data/prepare'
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
    const draft = await prepareOne({ text: '  お会計お願いします。 ', meaning: '' }, { scenes, fallbackScenes: ['scene-scene:bank'], source: '', database: db })
    expect(draft.value).toMatchObject({ text: 'お会計お願いします。', kind: 'sentence', sceneIds: ['scene-scene:restaurant'] })
    expect(draft.ai).toBe('off')
    const other = await prepareOne({ text: 'なるほど', meaning: '原来如此' }, { scenes, fallbackScenes: ['scene-scene:bank', 'gone'], source: '', database: db })
    expect(other.value).toMatchObject({ sceneIds: ['scene-scene:bank'], meaning: '原来如此', kind: 'word' })
  })

  it('多行按原顺序整理；已有表达标为重复，确认时合并场景而不新增', async () => {
    const scenes = await listScenes(db)
    const existing = await addEntry({ ...emptyForm(['scene-scene:social']), text: 'お疲れ様です', meaning: '辛苦了' }, db)
    const drafts: string[] = []
    const total = await prepareMany('見直す\nお疲れ様です\n見直す\n取り急ぎ｜先简单回复', { scenes, fallbackScenes: [], source: '', database: db }, (draft, index) => { drafts[index] = draft.value.text + (draft.duplicate ? '*' : '') })
    expect(total).toBe(3)
    expect(drafts).toEqual(['見直す', 'お疲れ様です*', '取り急ぎ'])

    const draft = await prepareOne({ text: 'お疲れ様です', meaning: '' }, { scenes, fallbackScenes: [], source: '', database: db })
    const result = await confirmDraft({ ...draft.value, sceneIds: ['scene-scene:colleague'], note: '同事之间' }, draft.duplicate?.id, db)
    expect(result.merged).toBe(true)
    expect(await db.entries.count()).toBe(1)
    expect(await db.entries.get(existing.id)).toMatchObject({ meaning: '辛苦了', note: '同事之间', sceneIds: ['scene-scene:social', 'scene-scene:colleague'] })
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
