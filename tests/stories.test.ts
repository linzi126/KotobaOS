import 'fake-indexeddb/auto'
import { speechLine } from '../src/data/reading-context'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readingGraph } from '../src/data/memories'
import { gradeEntry } from '../src/data/review'
import { exportBackup, parseBackup, previewRestore, restoreBackup, undoLastRestore } from '../src/data/backup'
import { KotobaDB } from '../src/data/db'
import { addEntry } from '../src/data/entries'
import { deleteScene, saveScene } from '../src/data/scenes'
import { storyLimit, type Entry } from '../src/data/schema'
import { coverage, deleteStory, findForm, highlight, nextPlan, parseStoryReply, pendingEntries, saveStory, storyPrompt, undoStory } from '../src/data/stories'
import { syncNow, type SyncConfig } from '../src/data/sync'

let db: KotobaDB
let other: KotobaDB
beforeEach(() => { db = new KotobaDB('story-' + crypto.randomUUID()); other = new KotobaDB('story-' + crypto.randomUUID()) })
afterEach(async () => { await db.delete(); await other.delete() })

const scene = { name: '会议', group: '职场', note: '' }
const map = (rows: Entry[]) => new Map(rows.map(row => [row.id, row]))
let clock = 0
const word = (text: string, more = {}) => addEntry({ text, reading: '', meaning: '', example: '', exampleMeaning: '', note: '', source: '', sceneIds: ['s'], ...more }, db, new Date(Date.UTC(2026, 0, 1, 0, ++clock)))
const reply = (value: object) => '好的\n```json\n' + JSON.stringify(value) + '\n```'
const now = new Date('2026-12-01T00:00:00Z')

describe('场景文章', () => {
  it('提示词带上收录时准备的素材；只把核对过的表达算作用上，没写进去的留到下次', async () => {
    const words = [
      await word('見直す', { reading: 'みなおす', meaning: '重新审视', example: '計画を見直す。', note: '场景句：見積もりを見直しましょう。（重新看一下报价吧。）' }),
      await word('資料'), await word('縁起物'), await word('検討する', { reading: 'けんとうする' }),
    ]
    const plan = nextPlan(words, [])
    const prompt = storyPrompt(scene, plan, map(words))
    expect(storyPrompt(scene, plan, map(words), "会议纪要")).toContain("请写成「会议纪要」")
    for (const part of ['职场 · 会议', '1. 見直す（みなおす，重新审视）', '素材：計画を見直す。', '素材：見積もりを見直しましょう。', '2. 資料']) expect(prompt).toContain(part)

    const story = parseStoryReply(reply({
      title: '打ち合わせ', genre: '对话', body: '田中：資料、見直しておきました。\n佐藤：ありがとうございます。', translation: '田中：资料我重新看过了。\n佐藤：谢谢。',
      uses: [{ text: '見直す', form: '見直し' }, { text: '資料', form: '資料' }, { text: '検討する', form: '検討し' }],
      skipped: [{ text: '縁起物', reason: '会议里不自然' }, { text: '資料', reason: 'x' }],
    }), 's', plan, now)
    // 検討する 被说成用上了，但正文里没有。
    expect(story.entryIds).toEqual([words[0], words[1], words[2]].map(row => row.id))
    expect(story.skipped).toEqual([{ entryId: words[2].id, reason: '会议里不自然' }])
    expect(pendingEntries(words, [story]).map(row => row.text)).toEqual(['縁起物', '検討する'])
    const result = coverage(story, map(words))
    expect(result.used.size).toBe(2)
    const parts = highlight('田中：資料、見直しておきました。', result.used)
    expect(parts.map(part => part.text).join('')).toBe('田中：資料、見直しておきました。')
    expect(parts.filter(part => part.entryId).map(part => part.text)).toEqual(['資料', '見直し'])
  })

  it('新词加进最新一篇，原文写进提示词，ID 不变；满 30 条后另写一篇', async () => {
    const first = await word('資料')
    const story = parseStoryReply(reply({ title: 'A', body: '資料を見る。' }), 's', nextPlan([first], []), now)
    expect(nextPlan([first], [story])).toEqual({ add: [], keep: [] })
    const second = await word('会議')
    const plan = nextPlan([first, second], [story])
    expect(plan.story?.id).toBe(story.id)
    expect(storyPrompt(scene, plan, map([first, second]))).toContain('資料を見る。')
    const next = parseStoryReply(reply({ title: '', body: '会議の資料を見る。' }), 's', plan, new Date('2026-12-02T00:00:00Z'))
    expect(next).toMatchObject({ id: story.id, title: 'A', createdAt: story.createdAt, entryIds: [first.id, second.id] })
    expect(() => parseStoryReply(reply({ title: 'A', body: '会議がある。' }), 's', plan, now)).toThrow('改写遗漏')

    const full = { ...story, entryIds: Array.from({ length: storyLimit }, (_, i) => 'x' + i) }
    expect(nextPlan([first], [full])).toEqual({ add: [first], keep: [] })
  })

  it('拒绝空正文、别的回复；变形要和原表达对得上', async () => {
    const plan = nextPlan([await word('資料')], [])
    expect(() => parseStoryReply(reply({ title: 'A', body: '' }), 's', plan)).toThrow('没有正文')
    expect(() => parseStoryReply(reply({ title: 'A', body: '今日は晴れ。' }), 's', plan)).toThrow('没有找到这个场景收录的表达')
    expect(() => parseStoryReply(reply({ items: [] }), 's', plan)).toThrow()
    expect(findForm('ご飯を食べた。', { text: '見る', reading: 'みる' }, '食べた')).toBe('')
    expect(findForm('映画をみた。', { text: '見る', reading: 'みる' }, 'みた')).toBe('')
    expect(findForm('はしゃいでいる。', { text: 'はしゃぐ', reading: '' }, 'はしゃいで')).toBe('はしゃいで')
  })

  it('保存、改写、删除都可以撤销；删除场景时文章一起删除', async () => {
    const saved = await saveScene({ name: '会议', icon: '', group: '职场' }, db)
    const entry = await word('資料', { sceneIds: [saved.id] })
    const story = parseStoryReply(reply({ title: 'A', body: '資料。' }), saved.id, nextPlan([entry], []), now)
    await saveStory(story, db)
    await saveStory({ ...story, title: 'B' }, db)
    expect(await undoStory(db)).toBe(true)
    expect((await db.stories.get(story.id))?.title).toBe('A')
    await deleteStory(story.id, db)
    expect(await db.stories.count()).toBe(0)
    await undoStory(db)
    expect(await db.stories.count()).toBe(1)
    expect(await undoStory(db)).toBe(false)
    await deleteScene(saved.id, db)
    expect(await db.stories.count()).toBe(0)
    expect(await db.entries.count()).toBe(1)
  })

  it('备份包含文章，可恢复和撤销；没有文章的旧备份照常读取', async () => {
    const entry = await word('資料')
    const story = parseStoryReply(reply({ title: 'A', body: '資料。' }), 's', nextPlan([entry], []), now)
    await saveStory(story, db)
    const backup = parseBackup(JSON.parse(JSON.stringify(await exportBackup(db))))
    expect((await previewRestore(backup, other)).stories.add).toBe(1)
    await restoreBackup(backup, other)
    expect(await other.stories.toArray()).toEqual([story])
    await undoLastRestore(other)
    expect(await other.stories.count()).toBe(0)
    const { stories: _, ...old } = await exportBackup(db)
    expect(parseBackup(old).stories).toEqual([])
  })

  it('文章随 GitHub 同步，删除也同步；放在旧版会忽略的位置，旧设备写回后不会丢', async () => {
    const config: SyncConfig = { repo: 'me/data', branch: 'main', path: 'k.json', token: 'github_pat_test' }
    const store = { sha: '', text: '' }
    let puts = 0
    const fetcher = (async (_url: string, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'GET') return store.sha ? Response.json({ sha: store.sha, encoding: 'base64', content: btoa(String.fromCharCode(...new TextEncoder().encode(store.text))) }) : new Response('{}', { status: 404 })
      store.text = new TextDecoder().decode(Uint8Array.from(atob(JSON.parse(String(init!.body)).content), char => char.charCodeAt(0)))
      store.sha = 'sha-' + ++puts
      return Response.json({ content: { sha: store.sha } })
    }) as typeof fetch
    const entry = await word('資料')
    const story = parseStoryReply(reply({ title: 'A', body: '資料。' }), 's', nextPlan([entry], []), now)
    await saveStory(story, db)
    await syncNow(config, undefined, db, fetcher)
    const file = JSON.parse(store.text)
    expect(file.backup).not.toHaveProperty('stories')
    expect(file.stories).toHaveLength(1)
    await syncNow(config, undefined, other, fetcher)
    expect(await other.stories.toArray()).toEqual([story])
    expect(await syncNow(config, undefined, other, fetcher)).toMatchObject({ pushed: false })

    // 旧版设备写回的文件没有文章：本机的保留，并重新写上去。
    delete file.stories
    delete file.deleted.stories
    store.text = JSON.stringify(file)
    store.sha = 'old-client'
    expect(await syncNow(config, undefined, other, fetcher)).toMatchObject({ removed: 0, pushed: true })
    expect(await other.stories.count()).toBe(1)
    expect(JSON.parse(store.text).stories).toHaveLength(1)

    await deleteStory(story.id, other)
    await syncNow(config, undefined, other, fetcher)
    expect(await syncNow(config, undefined, db, fetcher)).toMatchObject({ removed: 1 })
    expect(await db.stories.count()).toBe(0)
  })

  it('旧版（v7）数据库升级后原有数据不变', async () => {
    const { default: Dexie } = await import('dexie')
    const entry = await word('資料')
    const name = 'v7-' + crypto.randomUUID()
    const old = new Dexie(name)
    old.version(7).stores({ scenes: 'id,group,order', entries: 'id,due,createdAt,updatedAt,kind,*sceneIds,text', reviewLog: 'id,entryId,createdAt', settings: 'id' })
    await old.table('entries').add(entry)
    old.close()
    const upgraded = new KotobaDB(name)
    expect(await upgraded.entries.toArray()).toEqual([entry])
    expect(await upgraded.stories.count()).toBe(0)
    await upgraded.delete()
  })
})

describe('场景与词汇的双向关联', () => {
  it('同词跨场景分别计算，跳过、改词、移出和无关原句均不计入', async () => {
    const first = await saveScene({ name: '客户拜访', icon: '客', group: '职场' }, db)
    const second = await saveScene({ name: '开业庆典', icon: '店', group: '职场' }, db)
    const visit = await word('訪問', { sceneIds: [first.id, second.id] })
    const gift = await word('手土産', { sceneIds: [first.id], example: '手土産を持って帰省した。' })
    const rows = [visit, gift]
    const story = parseStoryReply(reply({ title: 'ご挨拶', body: '取引先を訪問しました。',
      skipped: [{ text: '手土産', reason: '另写' }] }), first.id, nextPlan(rows, []))
    const graph = readingGraph(first, rows, [story])
    expect(graph.byWord.get(visit.id)?.[0].lines[0].parts.find(part => part.entryId)?.entryId).toBe(visit.id)
    expect(graph.missing).toEqual([gift])
    expect(readingGraph(second, rows, [story]).missing).toEqual([visit])
    expect(readingGraph(first, [{ ...visit, text: '出張' }], [story]).memories).toEqual([])
    expect(readingGraph(first, [{ ...visit, sceneIds: [second.id] }], [story]).byWord.size).toBe(0)
    expect(nextPlan(rows, [story])).toEqual({ add: [gift], keep: [] })
  })

  it('场景句和旧个人原文不代替 AI 读物，也不参与续写', async () => {
    const scene = await saveScene({ name: '配货', icon: '配', group: '工作' }, db)
    const entry = await word('梱包', { sceneIds: [scene.id], note: '场景句：商品を梱包しました。（已经打包了商品。）' })
    expect(readingGraph(scene, [entry], []).missing).toEqual([entry])
    const story = parseStoryReply(reply({ title: '配達', body: '商品を梱包しました。' }), scene.id, nextPlan([entry], []))
    const old = { ...story, genre: '自写 · 原文' }
    expect(readingGraph(scene, [entry], [old]).missing).toEqual([entry])
    expect(nextPlan([entry], [old])).toEqual({ keep: [], add: [entry] })
    expect(readingGraph(scene, [entry], [story]).missing).toEqual([])
  })

  it('v2 备份只追加读物，恢复预览、合并及撤销均保留原词条、场景、历史和已有文章', async () => {
    const scene = await saveScene({ name: '交付', group: '职场', icon: '交' }, db)
    const entry = await word('納品', { sceneIds: [scene.id], meaning: '交货', example: '商品を納品します。', exampleMeaning: '交付商品。', note: '原备注' })
    await gradeEntry(entry.id, 3, 'recognize', db, now)
    const plan = nextPlan([entry], [])
    await saveStory(parseStoryReply(reply({ title: '予定', body: '明日納品します。' }), scene.id, plan), db)
    const before = await exportBackup(db)
    const added = parseStoryReply(reply({ title: '確認', genre: '对话', body: '納品はいつですか。\n来週です。', uses: [{ text: '納品', form: '納品' }] }), scene.id, plan)
    const copy = parseBackup(JSON.parse(JSON.stringify({ ...before, stories: [...before.stories, added] })))
    const preview = await previewRestore(copy, db)
    expect(preview.stories).toEqual({ add: 1, same: 1, older: 0, newer: 0 })
    for (const name of ['scenes', 'entries', 'reviewLog'] as const) expect(preview[name]).toEqual({ add: 0, same: 1, older: 0, newer: 0 })
    expect(await restoreBackup(copy, db)).toMatchObject({ added: 1, updated: 0 })
    const after = await exportBackup(db)
    expect(after).toMatchObject({ scenes: before.scenes, entries: before.entries, reviewLog: before.reviewLog })
    expect(readingGraph(scene, after.entries, after.stories).byWord.get(entry.id)).toHaveLength(2)
    await undoLastRestore(db)
    expect(await exportBackup(db)).toEqual({ ...before, exportedAt: expect.any(String) })
  })
})

it('根据实际用途选体裁，允许门诊清单和自由填写的载体，不强制剧情或字数', async () => {
  const medical = { name: '医院・药局', group: '生活', note: '' }
  const words = [await word('問診票')]
  const plan = nextPlan(words, [])
  expect(storyPrompt(medical, plan, map(words))).toContain('初诊问诊表')
  const custom = storyPrompt(medical, plan, map(words), '随访提醒', '复诊前填写', ['门诊公告'])
  for (const text of ['随访提醒', '复诊前填写', '已有形式：门诊公告', '問診票']) expect(custom).toContain(text)
  expect(custom).not.toContain('正文约')
})

it('问诊表和时间保留字段名，对话省略说话人', () => {
  expect(speechLine('症状：発熱', '问诊表')).toBe('症状：発熱')
  expect(speechLine('10:00 受付開始', '门诊公告')).toBe('10:00 受付開始')
  expect(speechLine('患者：熱があります。', '就诊对话')).toBe('熱があります。')
})
