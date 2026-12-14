import { createEmptyCard, FSRSVersion, type Card } from 'ts-fsrs'
import type { z } from 'zod'
import { tables, type KnowledgeItem } from './model'

export type StudyMode = 'recall' | 'dictation'
export type StudyCard = z.infer<typeof tables.cards>

const reviewTime = new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

export function reviewDate(value: string) {
  return reviewTime.format(new Date(value))
}

export function serializeCard(card: Card): StudyCard['state'] {
  const { due, last_review, ...values } = card
  return { ...values, due: due.toISOString(), last_review: last_review?.toISOString() ?? null }
}

export function createStudyCards(item: Pick<KnowledgeItem, 'id' | 'kind'>, now: Date): StudyCard[] {
  const modes: StudyMode[] = item.kind === 'grammar' ? ['recall'] : ['recall', 'dictation']
  const timestamp = now.toISOString()
  return modes.map(mode => ({
    id: crypto.randomUUID(), itemId: item.id, mode, due: timestamp, updatedAt: timestamp,
    scheduler: 'fsrs', schedulerVersion: FSRSVersion, state: serializeCard(createEmptyCard(now)),
  }))
}
