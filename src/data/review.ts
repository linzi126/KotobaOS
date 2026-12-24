import { State, type Grade } from 'ts-fsrs'
import { db } from './db'
import type { Entry, ReviewMode } from './schema'
import { gradeCard, pickMode } from './srs'

const learnAheadMs = 20 * 60_000

export function startOfDay(now = new Date()) {
  const day = new Date(now)
  day.setHours(0, 0, 0, 0)
  return day
}

/** 今天已经开始学习的新词数量。 */
export async function newLearnedToday(database = db, now = new Date()) {
  const logs = await database.reviewLog.where('createdAt').aboveOrEqual(startOfDay(now).toISOString()).toArray()
  return new Set(logs.filter(log => log.before.state === State.New).map(log => log.entryId)).size
}

const inScene = (sceneId?: string) => (entry: Entry) => !sceneId || entry.sceneIds.includes(sceneId)

export async function todayCounts(dailyNew: number, database = db, now = new Date(), sceneId?: string) {
  const due = await database.entries.where('due').belowOrEqual(now.toISOString())
    .filter(entry => entry.card.state !== State.New && inScene(sceneId)(entry)).count()
  const fresh = await database.entries.filter(entry => entry.card.state === State.New && inScene(sceneId)(entry)).count()
  const allowance = Math.max(0, dailyNew - await newLearnedToday(database, now))
  return { due, fresh: Math.min(fresh, allowance), freshTotal: fresh, allowance }
}

/**
 * 下一张卡：先复习已到期的，再处理 20 分钟内到期的学习中卡片，最后按收录先后学新词（受每日上限限制）。
 * 每次都从数据库计算，刷新页面或换设备后进度不丢。
 * only：'due' 只复习（不出新词）；'new' 只学新词（加上刚学、20 分钟内要再出现的卡片）。
 */
export type ReviewOnly = 'due' | 'new'

export async function nextCard(dailyNew: number, database = db, now = new Date(), sceneId?: string, only?: ReviewOnly): Promise<{ entry: Entry; mode: ReviewMode } | undefined> {
  const filter = inScene(sceneId)
  const due = only === 'new' ? undefined : await database.entries.where('due').belowOrEqual(now.toISOString())
    .filter(entry => entry.card.state !== State.New && filter(entry)).first()
  const ahead = due ?? await database.entries.where('due').belowOrEqual(new Date(now.getTime() + learnAheadMs).toISOString())
    .filter(entry => (entry.card.state === State.Learning || entry.card.state === State.Relearning) && filter(entry)).first()
  let entry = ahead
  if (!entry && only !== 'due' && await newLearnedToday(database, now) < dailyNew) {
    entry = await database.entries.orderBy('createdAt').filter(item => item.card.state === State.New && filter(item)).first()
  }
  return entry && { entry, mode: pickMode(entry) }
}

export async function gradeEntry(entryId: string, grade: Grade, mode: ReviewMode, database = db, now = new Date()) {
  return database.transaction('rw', [database.entries, database.reviewLog], async () => {
    const entry = await database.entries.get(entryId)
    if (!entry) throw new Error('这条表达已不存在。')
    const card = gradeCard(entry.card, grade, now)
    const timestamp = now.toISOString()
    await database.entries.put({ ...entry, card, due: card.due, updatedAt: timestamp })
    const log = { id: crypto.randomUUID(), entryId, rating: grade, mode, before: entry.card, createdAt: timestamp }
    await database.reviewLog.add(log)
    return log
  })
}

/** 撤销一次评分：恢复评分前的卡片并删除这条记录。 */
export async function undoReview(logId: string, database = db, now = new Date()) {
  return database.transaction('rw', [database.entries, database.reviewLog], async () => {
    const log = await database.reviewLog.get(logId)
    if (!log) return undefined
    const entry = await database.entries.get(log.entryId)
    if (entry) await database.entries.put({ ...entry, card: log.before, due: log.before.due, updatedAt: now.toISOString() })
    await database.reviewLog.delete(logId)
    return log.entryId
  })
}

/** 场景演练里没答出来的词：已学过的提前到现在复习；新词保持在新词队列。 */
export async function reviewSoon(ids: string[], database = db, now = new Date()) {
  const timestamp = now.toISOString()
  await database.transaction('rw', database.entries, async () => {
    for (const entry of await database.entries.bulkGet(ids)) {
      if (!entry || entry.card.state === State.New || entry.due <= timestamp) continue
      await database.entries.put({ ...entry, card: { ...entry.card, due: timestamp }, due: timestamp, updatedAt: timestamp })
    }
  })
}
