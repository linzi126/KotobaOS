import { createEmptyCard, fsrs, Rating, State, type Card, type Grade } from 'ts-fsrs'
import { cardSchema, type Entry, type ReviewMode, type SavedCard } from './schema'

export const scheduler = fsrs({ request_retention: 0.9, enable_fuzz: true })

export function serializeCard(card: Card): SavedCard {
  return cardSchema.parse({
    due: card.due.toISOString(),
    last_review: card.last_review ? card.last_review.toISOString() : null,
    stability: card.stability,
    difficulty: card.difficulty,
    scheduled_days: card.scheduled_days,
    learning_steps: card.learning_steps,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
  })
}

export function restoreCard(saved: SavedCard): Card {
  // elapsed_days 只存在于旧版数据，当前 FSRS 版本不再使用。
  const { elapsed_days: _unused, ...values } = saved
  return {
    ...values,
    due: new Date(saved.due),
    last_review: saved.last_review ? new Date(saved.last_review) : undefined,
    state: saved.state as State,
  }
}

export function newCard(now = new Date()) {
  return serializeCard(createEmptyCard(now))
}

export const ratings = [
  { grade: Rating.Again, label: '忘了', key: '1' },
  { grade: Rating.Hard, label: '模糊', key: '2' },
  { grade: Rating.Good, label: '记得', key: '3' },
  { grade: Rating.Easy, label: '简单', key: '4' },
] as const

export function gradeCard(saved: SavedCard, grade: Grade, now = new Date()) {
  return serializeCard(scheduler.next(restoreCard(saved), now, grade).card)
}

/** 每个评分对应的下次复习时间，用于按钮上的提示。 */
export function previewIntervals(saved: SavedCard, now = new Date()) {
  const preview = scheduler.repeat(restoreCard(saved), now)
  return ratings.map(rating => formatInterval(preview[rating.grade].card.due.getTime() - now.getTime()))
}

export function formatInterval(ms: number) {
  const minutes = Math.max(1, Math.round(ms / 60_000))
  if (minutes < 60) return minutes + ' 分钟'
  const hours = Math.round(minutes / 60)
  if (hours < 24) return hours + ' 小时'
  const days = Math.round(hours / 24)
  if (days < 31) return days + ' 天'
  const months = Math.round(days / 30)
  if (months < 12) return months + ' 个月'
  return (days / 365).toFixed(1).replace(/\.0$/, '') + ' 年'
}

export type Mastery = 'new' | 'learning' | 'familiar' | 'mastered'
export const masteryLabels: Record<Mastery, string> = { new: '未学', learning: '学习中', familiar: '熟悉', mastered: '已掌握' }
export const masteryOrder: Mastery[] = ['mastered', 'familiar', 'learning', 'new']

/** 掌握度按 FSRS 稳定性（记忆可保持的天数）划分。 */
export function mastery(card: SavedCard): Mastery {
  if (card.state === State.New) return 'new'
  if (card.state !== State.Review || card.stability < 7) return 'learning'
  return card.stability < 30 ? 'familiar' : 'mastered'
}

export function isNew(entry: Pick<Entry, 'card'>) {
  return entry.card.state === State.New
}

export function isDue(entry: Pick<Entry, 'card' | 'due'>, now = new Date()) {
  return !isNew(entry) && entry.due <= now.toISOString()
}

/** 可以出的题型：没有中文意思时只能认读，原句含目标词时可以填空。 */
export function availableModes(entry: Pick<Entry, 'meaning' | 'example' | 'text' | 'kind'>): ReviewMode[] {
  const modes: ReviewMode[] = ['recognize']
  if (entry.meaning.trim()) modes.push('produce')
  if (entry.kind !== 'sentence' && entry.example.includes(entry.text)) modes.push('cloze')
  return modes
}

/** 按复习次数轮换题型，第一次总是认读。 */
export function pickMode(entry: Pick<Entry, 'meaning' | 'example' | 'text' | 'kind' | 'card'>): ReviewMode {
  const modes = availableModes(entry)
  return modes[entry.card.reps % modes.length]
}

export function clozeText(entry: Pick<Entry, 'example' | 'text'>) {
  return entry.example.split(entry.text).join('＿＿＿')
}
