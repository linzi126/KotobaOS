import { fsrs, FSRSVersion, Rating, type Grade } from 'ts-fsrs'
import { z } from 'zod'
import { refreshAbilityStage } from './ability'
import { db } from './db'
import { gradeDictation } from './dictation'
export { gradeDictation } from './dictation'
import { createStudyCards, serializeCard, type StudyCard, type StudyMode } from './study-card'

const savedCard = z.object({
  due: z.iso.datetime(),
  last_review: z.iso.datetime().nullable(),
  state: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  stability: z.number().nonnegative(),
  difficulty: z.number().nonnegative(),
  scheduled_days: z.number().nonnegative(),
  learning_steps: z.number().int().nonnegative(),
  reps: z.number().int().nonnegative(),
  lapses: z.number().int().nonnegative(),
})
const grades: Grade[] = [Rating.Again, Rating.Hard, Rating.Good, Rating.Easy]
const sessionSchema = z.object({ cardId: z.string(), cardUpdatedAt: z.iso.datetime().optional(), answer: z.string(), revealed: z.boolean(), hints: z.number().int().nonnegative() })
export type StudyDraft = z.infer<typeof sessionSchema>
const sessionId = 'active-study'

const roundSchema = z.object({ minutes: z.number().int().min(1).max(90), completed: z.number().int().nonnegative() })

function roundId(mode: StudyMode) { return 'study-round:' + mode }
function draftId(mode?: StudyMode) { return mode ? sessionId + ':' + mode : sessionId }

async function saveRoundState(mode: StudyMode, state: z.infer<typeof roundSchema>, now: Date, database: typeof db) {
  const table = database.table('sessions')
  const current = await table.get(roundId(mode))
  const timestamp = now.toISOString()
  await table.put({
    id: roundId(mode), state, startedAt: current?.state?.minutes === state.minutes && state.completed ? current.startedAt : timestamp,
    updatedAt: timestamp,
  })
}

export async function readStudyRound(mode: StudyMode, minutes: number, database = db) {
  const row = await database.table('sessions').get(roundId(mode))
  const state = roundSchema.safeParse(row?.state).data
  return state?.minutes === minutes ? state.completed : 0
}

export async function resetStudyRound(mode: StudyMode, minutes: number, database = db) {
  await database.transaction('rw', ['sessions'], () =>
    saveRoundState(mode, roundSchema.parse({ minutes, completed: 0 }), new Date(), database))
}

export async function enrollExisting(database = db, now = new Date()) {
  return database.transaction('rw', ['knowledge', 'cards'], async () => {
    const cards = database.table<StudyCard>('cards')
    let after: string | undefined
    let count = 0
    for (;;) {
      const items = await (after ? database.knowledge.where('id').above(after) : database.knowledge.orderBy('id')).limit(300).toArray()
      if (!items.length) return count
      const existing = await cards.where('itemId').anyOf(items.map(item => item.id)).toArray()
      const ids = new Set(existing.map(card => card.itemId + ':' + card.mode))
      const additions = items.flatMap(item => createStudyCards(item, now).filter(card => !ids.has(item.id + ':' + card.mode)))
      await cards.bulkAdd(additions)
      count += additions.length
      after = items.at(-1)?.id
    }
  })
}

function dueCards(database: typeof db, mode: StudyMode, now: Date) {
  return database.table<StudyCard>('cards').where('[mode+due]').between([mode, ''], [mode, now.toISOString()], true, true)
}

function cardsByState(database: typeof db, mode: StudyMode, state: number, now: Date) {
  return database.table<StudyCard>('cards').where('[mode+state.state+due]')
    .between([mode, state, ''], [mode, state, now.toISOString()], true, true)
}

function startOfDay(now: Date) {
  const start = new Date(now)
  start.setHours(0, 0, 0, 0)
  return start.toISOString()
}

export async function getPlan(mode: StudyMode, minutes: number, database = db, now = new Date()) {
  const since = new Date(now.getTime() - 14 * 86400_000).toISOString()
  const [due, today, counts, preferences, attempts] = await Promise.all([
    dueCards(database, mode, now).count(),
    database.table('reviews').where('createdAt').between(startOfDay(now), now.toISOString(), true, true).count(),
    Promise.all([1, 2, 3].map(state => cardsByState(database, mode, state, now).count())),
    database.table('settings').get('study-preferences'),
    database.table('attempts').where('createdAt').between(since, now.toISOString(), true, true)
      .reverse().filter(row => typeof row.correct === 'boolean').limit(40).toArray(),
  ])
  const backlog = counts.reduce((count, value) => count + value, 0)
  const configuredLimit = preferences?.value?.newItems
  const personalLimit = Number.isInteger(configuredLimit) && configuredLimit >= 0 && configuredLimit <= 50 ? configuredLimit : 8
  const accuracy = attempts.length >= 5 ? attempts.filter(row => row.correct).length / attempts.length : null
  const accuracyLimit = accuracy !== null && accuracy < .7 ? Math.floor(personalLimit / 2) : personalLimit
  const newLimit = Math.min(accuracyLimit, backlog >= 20 ? 0 : backlog >= 10 ? 3 : personalLimit)
  return { due, reviewDue: backlog, fresh: Math.max(0, due - backlog), today, budget: Math.max(1, Math.floor(minutes * (mode === 'dictation' ? 1 : 2))), newLimit, accuracy }
}

export async function nextCard(mode: StudyMode, database = db, now = new Date(), newLimit = 8) {
  const reviews = await database.table('reviews').where('createdAt').between(
    new Date(Math.min(Date.parse(startOfDay(now)), now.getTime() - 10 * 60_000)).toISOString(),
    now.toISOString(), true, true,
  ).toArray()
  const newlyReviewed = new Set(reviews.filter(log => log.createdAt >= startOfDay(now) && log.snapshot?.previousReps === 0).map(log => log.itemId)).size
  const byItem = new Map<string, Set<string>>()
  for (const log of reviews) {
    if (now.getTime() - Date.parse(log.createdAt) >= 10 * 60_000) continue
    const ids = byItem.get(log.itemId) || new Set<string>()
    ids.add(log.cardId)
    byItem.set(log.itemId, ids)
  }
  function available(candidate: StudyCard) {
    const recent = byItem.get(candidate.itemId)
    return !recent || (recent.size === 1 && recent.has(candidate.id))
  }
  const queue = await Promise.all([1, 2, 3].map(state => cardsByState(database, mode, state, now).filter(available).first()))
  const scheduled = queue.filter((card): card is StudyCard => Boolean(card)).sort((a, b) => a.due.localeCompare(b.due))[0]
  const fresh = !scheduled && newlyReviewed < newLimit
    ? await cardsByState(database, mode, 0, now).filter(available).limit(24).toArray()
    : []
  const candidates = await database.knowledge.bulkGet(fresh.map(card => card.itemId))
  let preferred: StudyCard | undefined
  let encounters = -1
  fresh.forEach((card, index) => {
    const item = candidates[index]
    if (item && item.encounters > encounters) {
      preferred = card
      encounters = item.encounters
    }
  })
  const card = scheduled || preferred
  if (!card) return
  const item = await database.knowledge.get(card.itemId)
  if (item) return { card, item }
}

export async function readStudyDraft(database = db, mode?: StudyMode) {
  const table = database.table('sessions')
  const entry = (await table.get(draftId(mode))) || (mode ? await table.get(sessionId) : undefined)
  return sessionSchema.safeParse(entry?.state).data
}

export async function resumeStudyCard(draft: StudyDraft, mode: StudyMode, database = db, now = new Date()) {
  const card = await database.table<StudyCard>('cards').get(draft.cardId)
  if (!card || card.mode !== mode || card.due > now.toISOString() ||
    (draft.cardUpdatedAt && draft.cardUpdatedAt !== card.updatedAt)) return
  const item = await database.knowledge.get(card.itemId)
  if (item) return { card, item }
}

export async function saveStudyDraft(draft: StudyDraft, database = db, mode?: StudyMode) {
  const table = database.table('sessions')
  await database.transaction('rw', [table, database.table('cards')], async () => {
    if (draft.cardUpdatedAt) {
      const card = await database.table<StudyCard>('cards').get(draft.cardId)
      if (card?.updatedAt !== draft.cardUpdatedAt) return
    }
    const id = draftId(mode)
    const current = await table.get(id)
    const now = new Date().toISOString()
    await table.put({ id, state: draft, startedAt: current?.startedAt || now, updatedAt: now })
  })
}

// Call inside the transaction that validates the card and persists the attempt.
async function scheduleReview(card: StudyCard, rating: Grade, retention: number, database: typeof db, now: Date) {
  const before = savedCard.parse(card.state)
  const next = fsrs({ request_retention: retention }).next(before, now, rating).card
  const createdAt = now.toISOString()
  const due = next.due.toISOString()
  const state = serializeCard(next)
  await database.table<StudyCard>('cards').put({ ...card, due, updatedAt: createdAt, state, schedulerVersion: FSRSVersion })
  await database.table('reviews').add({
    id: crypto.randomUUID(), itemId: card.itemId, cardId: card.id, rating, createdAt,
    snapshot: { ...state, previousReps: before.reps },
  })
  return { due, createdAt }
}

export async function schedulePracticeRecall(itemId: string, correct: boolean, database: typeof db, now: Date) {
  const card = await database.table<StudyCard>('cards').where('[itemId+mode]').equals([itemId, 'recall']).first()
  if (!card || card.due > now.toISOString()) return
  const since = new Date(now.getTime() - 10 * 60_000).toISOString()
  const sibling = await database.table('reviews').where('itemId').equals(itemId)
    .filter(log => log.cardId !== card.id && log.createdAt > since).first()
  if (sibling) return
  const value = (await database.table('settings').get('study-preferences'))?.value?.retention
  const retention = Number.isInteger(value) && value >= 70 && value <= 97 ? value / 100 : .9
  return (await scheduleReview(card, correct ? Rating.Good : Rating.Again, retention, database, now)).due
}

export async function commitReview(card: StudyCard, input: {
  rating: Grade; response: string; hints: number; retention: number; minutes?: number
}, database = db, now = new Date()) {
  if (!grades.includes(input.rating) || input.retention < 0.7 || input.retention > 0.97 || !Number.isFinite(input.retention)) {
    throw new Error('复习评分或目标保持率无效。')
  }
  return database.transaction('rw', ['knowledge', 'cards', 'reviews', 'exercises', 'attempts', 'mistakes', 'sessions', 'usages'], async () => {
    const cards = database.table<StudyCard>('cards')
    const current = await cards.get(card.id)
    const item = await database.knowledge.get(card.itemId)
    if (!item || !current || current.updatedAt !== card.updatedAt || current.state.reps !== card.state.reps || current.due > now.toISOString()) {
      throw new Error('卡片已更新或尚未到期，请重新加载队列。')
    }
    const correct = current.mode === 'dictation' ? gradeDictation(input.response, item.expression, item.kana) : null
    const rating = correct === false ? Rating.Again : input.rating
    const { due, createdAt } = await scheduleReview(current, rating, input.retention, database, now)
    const exerciseId = crypto.randomUUID()
    const attemptId = crypto.randomUUID()
    const gloss = item.zh || item.ja || item.en
    const prompt = current.mode === 'dictation' ? '听写：听音后输入日文' : gloss || '回想表达的意思和用法：' + item.expression
    await database.table('exercises').add({
      id: exerciseId, itemId: item.id, mode: current.mode, prompt,
      answers: current.mode === 'dictation' ? [item.expression, item.kana].filter(Boolean) : [gloss ? item.expression : '自评释义或用法'],
      explanation: gloss || '',
      createdAt,
    })
    await database.table('attempts').add({ id: attemptId, itemId: item.id, exerciseId, response: input.response, correct, hints: input.hints, createdAt })
    if (rating === Rating.Again || correct === false) {
      await database.table('mistakes').add({
        id: crypto.randomUUID(), itemId: item.id, attemptId, category: current.mode === 'dictation' ? '听写错误' : '主动回忆失败',
        reason: '', retestIds: [], createdAt,
      })
    }
    const mode = current.mode === 'recall' || current.mode === 'dictation' ? current.mode : undefined
    const sessions = database.table('sessions')
    for (const id of new Set([draftId(mode), sessionId])) {
      if ((await sessions.get(id))?.state?.cardId === current.id) await sessions.delete(id)
    }
    let completed: number | undefined
    if (mode && input.minutes !== undefined) {
      completed = 1 + await readStudyRound(mode, input.minutes, database)
      await saveRoundState(mode, roundSchema.parse({ minutes: input.minutes, completed }), now, database)
    }
    await refreshAbilityStage(item.id, database)
    return { rating, correct, due, completed }
  })
}

export async function estimatedRetention(database = db, now = new Date()) {
  const model = fsrs()
  let sum = 0
  let count = 0
  await database.table<StudyCard>('cards').each(card => {
    if (card.schedulerVersion !== FSRSVersion || !card.state.last_review) return
    const state = savedCard.safeParse(card.state)
    if (!state.success || state.data.stability <= 0 || !state.data.last_review || state.data.last_review > now.toISOString()) return
    const value = model.retrievability(state.data, now)
    if (!Number.isFinite(value)) return
    sum += value
    count++
  })
  return { count, value: count ? sum / count : null }
}
