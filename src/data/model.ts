import { z } from 'zod'

export const kind = z.enum(['word', 'phrase', 'grammar', 'idiom', 'collocation', 'honorific', 'expression', 'context'])
export const inboxStatus = z.enum(['pending', 'processing', 'review', 'filed', 'failed'])
const id = z.string().min(1).max(128)
const date = z.iso.datetime()
const text = z.string()
const list = z.array(text)
const provenance = z.enum(['manual', 'local', 'ai', 'import'])

export const inboxSchema = z.strictObject({
  id, raw: text.min(1), source: text, status: inboxStatus, createdAt: date, updatedAt: date,
})

export const rubyPart = z.strictObject({ text: text.min(1), reading: text })
const textAnnotation = z.strictObject({ text: text.min(1), parts: z.array(rubyPart).min(1) })
  .refine(value => value.parts.map(part => part.text).join('') === value.text, { message: '注音分段与原文不一致' })
export type RubyPart = z.infer<typeof rubyPart>

export const knowledgeSchema = z.strictObject({
  id, kind, expression: text.trim().min(1), original: text, kana: text,
  ruby: z.array(z.strictObject({ text, reading: text })), annotations: z.array(textAnnotation).optional(),
  zh: text, ja: text, en: text.optional(), partOfSpeech: text, collocations: list, synonyms: list, antonyms: list,
  restrictions: list, scenes: list, register: text, source: text, context: text, notes: text,
  favorite: z.boolean(), stage: z.number().int().min(0).max(5), encounters: z.number().int().min(0),
  provenance, confirmed: z.boolean(), createdAt: date, updatedAt: date,
})

const tagSchema = z.strictObject({
  id, dimension: z.enum(['scene', 'domain', 'register', 'structure', 'priority', 'source']),
  label: text.min(1), parentId: id.nullable(), aliases: list,
})
const item = { id, itemId: id }
const timed = { ...item, createdAt: date }
const meaning = z.strictObject({ ...item, zh: text, ja: text, qualifier: text, en: text.optional(), dictionaryId: text.optional() })
const cards = z.strictObject({
  ...item,
  mode: z.enum(['reading', 'listening', 'recall', 'dictation', 'context']),
  due: date,
  updatedAt: date,
  scheduler: z.literal('fsrs'),
  schedulerVersion: text.min(1),
  state: z.record(z.string(), z.json()),
})
export const authoredExercise = z.strictObject({
  format: z.enum(['choice', 'order', 'text']),
  options: z.array(text.min(1)).max(20),
  reference: text, audio: text.optional(),
})
const exercise = z.strictObject({ ...timed, mode: text, prompt: text, answers: list, explanation: text, authored: authoredExercise.optional() })
export const retellAssessment = z.enum(['main-points', 'partial', 'retry'])
const attempt = z.strictObject({
  ...timed, exerciseId: id, response: text, correct: z.boolean().nullable(),
  hints: z.number().int().min(0), retellAssessment: retellAssessment.optional(),
})
export type RetellAssessment = z.infer<typeof retellAssessment>

export const tables = {
  inbox: inboxSchema,
  knowledge: knowledgeSchema,
  meanings: meaning,
  readings: z.strictObject({ ...item, kana: text, confirmed: z.boolean() }),
  examples: z.strictObject({ ...item, ja: text, zh: text, source: text }),
  tags: tagSchema,
  knowledgeTags: z.strictObject({ ...item, tagId: id, meaningId: id.nullable(), confirmed: z.boolean(), confidence: z.number().min(0).max(1).nullable() }),
  relations: z.strictObject({ ...item, targetId: id, kind: text.min(1) }),
  encounters: z.strictObject({ ...timed, source: text, context: text }),
  cards,
  reviews: z.strictObject({ ...timed, cardId: id, rating: z.number().int().min(1).max(4), snapshot: z.record(z.string(), z.json()) }),
  exercises: exercise,
  attempts: attempt,
  mistakes: z.strictObject({ ...timed, attemptId: id, category: text, reason: text, retestIds: z.array(id) }),
  usages: z.strictObject({ ...timed, scene: text, expression: text, successful: z.boolean().nullable(), correction: text, reflection: text }),
  sessions: z.strictObject({ id, startedAt: date, updatedAt: date, state: z.record(z.string(), z.json()) }),
  settings: z.strictObject({ id, value: z.json() }),
  imports: z.strictObject({ id, createdAt: date, name: text, count: z.number().int().min(0) }),
}

export type TableName = keyof typeof tables
export type Inbox = z.infer<typeof inboxSchema>
export type KnowledgeItem = z.infer<typeof knowledgeSchema>
export type Row = { id: string } & Record<string, unknown>
