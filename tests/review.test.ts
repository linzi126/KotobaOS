import 'fake-indexeddb/auto'
import { Rating } from 'ts-fsrs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { KotobaDB } from '../src/data/db'
import { addEntry, type EntryInput } from '../src/data/entries'
import { gradeEntry, nextCard, reviewSoon, todayCounts, undoReview } from '../src/data/review'
import { availableModes, clozeText, formatInterval, mastery, newCard, pickMode, previewIntervals } from '../src/data/srs'

let db: KotobaDB
const base: EntryInput = { text: '', reading: '', meaning: '', example: '', exampleMeaning: '', note: '', source: '', sceneIds: [] }
beforeEach(() => { db = new KotobaDB('review-' + crypto.randomUUID()) })
afterEach(async () => { await db.delete() })

describe('复习队列', () => {
  it('新表达按收录顺序出现，受每日上限限制，评分后排到以后', async () => {
    const t0 = new Date('2026-12-14T09:00:00Z')
    const first = await addEntry({ ...base, text: '見直す', meaning: '重新审视' }, db, t0)
    await addEntry({ ...base, text: '取り急ぎ', meaning: '先简单（回复）' }, db, new Date(t0.getTime() + 1000))

    const card = await nextCard(1, db, t0)
    expect(card?.entry.id).toBe(first.id)
    expect(card?.mode).toBe('recognize')

    const log = await gradeEntry(first.id, Rating.Easy, 'recognize', db, t0)
    const graded = (await db.entries.get(first.id))!
    expect(graded.card.state).not.toBe(0)
    expect(graded.due > t0.toISOString()).toBe(true)
    expect(log.before.state).toBe(0)

    // 每日上限 1：今天不再出第二个新表达。
    expect(await nextCard(1, db, t0)).toBeUndefined()
    expect((await todayCounts(1, db, t0)).fresh).toBe(0)
    expect((await nextCard(2, db, t0))?.entry.text).toBe('取り急ぎ')
  })

  it('只学新表达 / 只复习到期：互不混入', async () => {
    const t0 = new Date('2026-12-01T09:00:00Z')
    const old = await addEntry({ ...base, text: '会計', meaning: '结账' }, db, t0)
    await gradeEntry(old.id, Rating.Easy, 'recognize', db, t0)
    const later = new Date('2026-12-30T09:00:00Z')
    const fresh = await addEntry({ ...base, text: '議事録', meaning: '会议记录' }, db, later)
    expect((await nextCard(10, db, later))?.entry.id).toBe(old.id)
    expect((await nextCard(10, db, later, undefined, 'new'))?.entry.id).toBe(fresh.id)
    expect((await nextCard(10, db, later, undefined, 'due'))?.entry.id).toBe(old.id)
    await gradeEntry(old.id, Rating.Easy, 'recognize', db, later)
    expect(await nextCard(10, db, later, undefined, 'due')).toBeUndefined()
    // 刚学的新表达答错，20 分钟内在「只学新表达」里再出现。
    await gradeEntry(fresh.id, Rating.Again, 'recognize', db, later)
    expect((await nextCard(10, db, later, undefined, 'new'))?.entry.id).toBe(fresh.id)
  })

  it('答错的学习中卡片在 20 分钟内再次出现；撤销恢复原状态', async () => {
    const t0 = new Date('2026-12-14T09:00:00Z')
    const entry = await addEntry({ ...base, text: '恐れ入ります', meaning: '不好意思（客气）' }, db, t0)
    const log = await gradeEntry(entry.id, Rating.Again, 'recognize', db, t0)
    const again = await nextCard(0, db, t0)
    expect(again?.entry.id).toBe(entry.id)

    expect(await undoReview(log.id, db)).toBe(entry.id)
    const restored = (await db.entries.get(entry.id))!
    expect(restored.card.state).toBe(0)
    expect(await db.reviewLog.count()).toBe(0)
  })

  it('到期复习优先；可以只复习某个场景；演练中不熟的提前到现在', async () => {
    const t0 = new Date('2026-12-01T09:00:00Z')
    const a = await addEntry({ ...base, text: '会計', meaning: '结账', sceneIds: ['s-food'] }, db, t0)
    const b = await addEntry({ ...base, text: '議事録', meaning: '会议记录', sceneIds: ['s-work'] }, db, t0)
    await gradeEntry(a.id, Rating.Good, 'recognize', db, t0)
    await gradeEntry(a.id, Rating.Good, 'recognize', db, new Date(t0.getTime() + 11 * 60_000))
    await gradeEntry(b.id, Rating.Easy, 'recognize', db, t0)
    const later = new Date('2026-12-30T09:00:00Z')
    const counts = await todayCounts(10, db, later)
    expect(counts.due).toBe(2)
    expect((await todayCounts(10, db, later, 's-work')).due).toBe(1)
    expect((await nextCard(10, db, later, 's-work'))?.entry.id).toBe(b.id)

    const soon = new Date('2026-12-02T09:00:00Z')
    expect((await todayCounts(10, db, soon)).due).toBe(0)
    await reviewSoon([a.id, b.id], db, soon)
    expect((await todayCounts(10, db, soon)).due).toBe(2)
  })
})

describe('题型与显示', () => {
  it('按复习次数轮换题型；没有中文只出认读；原句含目标词才出填空', () => {
    const card = { due: '2026-12-14T00:00:00.000Z', last_review: null, stability: 0, difficulty: 0, scheduled_days: 0, learning_steps: 0, reps: 0, lapses: 0, state: 0 as const }
    const entry = { kind: 'word' as const, text: '見直す', meaning: '重新审视', example: '計画を見直す。', card }
    expect(availableModes(entry)).toEqual(['recognize', 'produce', 'cloze'])
    expect(pickMode(entry)).toBe('recognize')
    expect(pickMode({ ...entry, card: { ...card, reps: 1 } })).toBe('produce')
    expect(pickMode({ ...entry, card: { ...card, reps: 2 } })).toBe('cloze')
    expect(availableModes({ ...entry, meaning: '' })).toEqual(['recognize', 'cloze'])
    expect(availableModes({ ...entry, kind: 'sentence' })).toEqual(['recognize', 'produce'])
    expect(clozeText(entry)).toBe('計画を＿＿＿。')
  })

  it('掌握度按稳定性分级，间隔用中文显示', () => {
    const card = { due: '2026-12-14T00:00:00.000Z', last_review: null, stability: 0, difficulty: 5, scheduled_days: 0, learning_steps: 0, reps: 3, lapses: 0, state: 2 as const }
    expect(mastery({ ...card, state: 0 })).toBe('new')
    expect(mastery({ ...card, stability: 3 })).toBe('learning')
    expect(mastery({ ...card, stability: 10 })).toBe('familiar')
    expect(mastery({ ...card, stability: 45 })).toBe('mastered')
    expect(formatInterval(5 * 60_000)).toBe('5 分钟')
    expect(formatInterval(3 * 86_400_000)).toBe('3 天')
    expect(previewIntervals(newCard())).toEqual(['1 分钟', expect.stringMatching(/分钟$/), '10 分钟', expect.stringMatching(/天$/)])
  })
})
