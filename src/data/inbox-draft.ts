import { z } from 'zod'
import { db } from './db'
import { kind } from './model'

export function preparationId(inboxId: string) { return 'inbox-draft:' + inboxId }

const draftSchema = z.object({
  provenance: z.enum(['local', 'ai']),
  rows: z.array(z.object({
    candidate: z.object({
      inboxId: z.string(), expression: z.string(), kind, kana: z.string().nullable(),
      meanings: z.array(z.object({
        zh: z.string(), ja: z.string(), qualifier: z.string(),
        en: z.string().optional(), dictionaryId: z.string().optional(),
      })),
      tags: z.array(z.string()), tagConfidence: z.record(z.string(), z.number().min(0).max(1)).optional(),
      examples: z.array(z.object({ ja: z.string(), zh: z.string() })),
      collocations: z.array(z.string()).optional(),
      synonyms: z.array(z.string()).optional(), usage: z.string().optional(),
    }),
    selected: z.boolean(), mergeId: z.string(), surface: z.string().optional(),
  })),
})
export type InboxPreparation = z.infer<typeof draftSchema>

export async function loadPreparation(inboxId: string, database = db) {
  const entry = await database.table('sessions').get(preparationId(inboxId))
  const result = draftSchema.safeParse(entry?.state)
  return result.success && result.data.rows.every(row => row.candidate.inboxId === inboxId) ? result.data : undefined
}

export async function savePreparation(inboxId: string, draft: InboxPreparation, database = db, processingToken?: string) {
  const state = draftSchema.parse(draft)
  if (!state.rows.length || state.rows.some(row => row.candidate.inboxId !== inboxId)) throw new Error('候选草稿关联不符。')
  return database.transaction('rw', ['inbox', 'sessions'], async () => {
    const original = await database.inbox.get(inboxId)
    if (!original || original.status === 'filed') throw new Error('原文已入库或找不到。')
    if (processingToken && (original.status !== 'processing' || original.updatedAt !== processingToken)) {
      throw new Error('原文正在其他页面整理或已经更新。')
    }
    const id = preparationId(inboxId)
    const sessions = database.table('sessions')
    const previous = await sessions.get(id)
    const updatedAt = new Date().toISOString()
    await sessions.put({
      id, startedAt: previous?.startedAt || updatedAt, updatedAt,
      state: JSON.parse(JSON.stringify(state)),
    })
    await database.inbox.update(inboxId, { status: 'review', updatedAt })
  })
}

export async function startPreparation(inboxId: string, database = db) {
  return database.transaction('rw', ['inbox'], async () => {
    const original = await database.inbox.get(inboxId)
    if (!original || original.status === 'filed') throw new Error('原文已入库或找不到。')
    const token = new Date(Math.max(Date.now(), Date.parse(original.updatedAt) + 1)).toISOString()
    await database.inbox.update(inboxId, { status: 'processing', updatedAt: token })
    return token
  })
}

export async function failPreparation(inboxId: string, token: string, database = db) {
  await database.transaction('rw', ['inbox', 'sessions'], async () => {
    const original = await database.inbox.get(inboxId)
    if (original?.status !== 'processing' || original.updatedAt !== token) return
    const saved = await loadPreparation(inboxId, database)
    await database.inbox.update(inboxId, { status: saved ? 'review' : 'failed', updatedAt: new Date().toISOString() })
  })
}
