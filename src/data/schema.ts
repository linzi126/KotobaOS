import { z } from 'zod'

const id = z.string().min(1).max(128)
const date = z.iso.datetime()

export const entryKinds = ['word', 'phrase', 'sentence'] as const
export const kindLabels: Record<EntryKind, string> = { word: '单词', phrase: '短语', sentence: '句子' }

/** 场景：按「分组 → 场景」两层组织，例如 生活 → 餐厅。 */
export const sceneSchema = z.strictObject({
  id,
  name: z.string().trim().min(1).max(40),
  icon: z.string().max(16),
  group: z.string().trim().min(1).max(20),
  order: z.number().int(),
  note: z.string().max(500),
  createdAt: date,
  updatedAt: date,
})

/** FSRS 卡片状态，日期以 ISO 字符串保存。 */
export const cardSchema = z.object({
  due: date,
  last_review: date.nullable(),
  stability: z.number().nonnegative(),
  difficulty: z.number().nonnegative(),
  elapsed_days: z.number().nonnegative().optional(),
  scheduled_days: z.number().nonnegative(),
  learning_steps: z.number().int().nonnegative(),
  reps: z.number().int().nonnegative(),
  lapses: z.number().int().nonnegative(),
  state: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
})

/** 一条表达：单词、短语或句子。一条表达对应一张记忆卡。 */
export const entrySchema = z.strictObject({
  id,
  kind: z.enum(entryKinds),
  text: z.string().trim().min(1).max(500),
  reading: z.string().max(1000),
  meaning: z.string().max(1000),
  example: z.string().max(1000),
  exampleMeaning: z.string().max(1000),
  note: z.string().max(2000),
  source: z.string().max(200),
  sceneIds: z.array(id).max(50),
  starred: z.boolean(),
  card: cardSchema,
  due: date,
  createdAt: date,
  updatedAt: date,
})

export const reviewModes = ['recognize', 'produce', 'cloze', 'legacy'] as const
export const reviewSchema = z.strictObject({
  id,
  entryId: id,
  rating: z.number().int().min(1).max(4),
  mode: z.enum(reviewModes),
  /** 评分前的卡片，用于撤销。 */
  before: cardSchema,
  createdAt: date,
})

/** 场景文章：把一个场景里收录的表达写进一篇日本人在这个场景真实会读到或说到的文章。由用户借助 AI 聊天生成。 */
export const storyLimit = 30
export const storySchema = z.strictObject({
  id,
  sceneId: id,
  title: z.string().trim().min(1).max(100),
  genre: z.string().max(40),
  body: z.string().trim().min(1).max(10000),
  translation: z.string().max(10000),
  /** 这篇文章负责用上的表达（每篇最多 storyLimit 条）。 */
  entryIds: z.array(id).max(storyLimit),
  /** AI 报告的用法：表达在正文里出现的原样写法，应用会再核对。 */
  uses: z.array(z.strictObject({ entryId: id, form: z.string().max(100) })).max(storyLimit),
  /** AI 认为放进这个场景不自然而没有用的表达和原因。 */
  skipped: z.array(z.strictObject({ entryId: id, reason: z.string().max(300) })).max(storyLimit),
  createdAt: date,
  updatedAt: date,
})

export type Scene = z.infer<typeof sceneSchema>
export type Story = z.infer<typeof storySchema>
export type Entry = z.infer<typeof entrySchema>
export type EntryKind = Entry['kind']
export type SavedCard = z.infer<typeof cardSchema>
export type ReviewLog = z.infer<typeof reviewSchema>
export type ReviewMode = ReviewLog['mode']
