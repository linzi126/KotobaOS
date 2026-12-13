import { db } from './db'

const dimensions = {
  reading: '阅读与读音',
  listening: '听力理解',
  dictation: '听写',
  recall: '主动回忆',
  grammar: '语法与搭配运用',
  speaking: '口语表达',
  usage: '实际使用',
} as const

type Dimension = keyof typeof dimensions
type Observation = { at: string; correct: boolean }
type Attempt = { id: string; exerciseId: string; correct: boolean | null; createdAt: string }
type Review = { createdAt: string; rating: number }
type Usage = { createdAt: string; successful: boolean | null; scene: string }

export const abilityTables = ['attempts', 'exercises', 'reviews', 'usages'] as const

const exerciseDimensions: Record<string, Dimension> = {
  kana: 'reading', listeningCloze: 'listening', audioRecognition: 'listening',
  dictation: 'dictation', wordDictation: 'dictation', collocation: 'dictation', grammarDictation: 'dictation',
  sentence: 'dictation', passage: 'dictation',
  zhRecall: 'recall', jaRecall: 'recall', spelling: 'recall', cloze: 'recall',
  'kana-recall': 'recall', 'context-cloze': 'recall',
  grammarCloze: 'grammar', grammarChoice: 'grammar', collocationChoice: 'grammar',
}

function samples(attempts: Observation[]) {
  const recent = attempts.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 5)
  return { recent, positive: recent.filter(row => row.correct).length }
}

export async function abilityEvidence(itemId: string, database = db) {
  const [attempts, reviews, uses] = await Promise.all([
    database.table<Attempt>('attempts').where('itemId').equals(itemId).toArray(),
    database.table<Review>('reviews').where('itemId').equals(itemId).toArray(),
    database.table<Usage>('usages').where('itemId').equals(itemId).toArray(),
  ])
  const graded = attempts.filter(row => row.correct !== null)
  const exercises = await database.table<{ id: string; mode: string }>('exercises').bulkGet(graded.map(row => row.exerciseId))
  const evidence = new Map<Dimension, Observation[]>()
  graded.forEach((row, index) => {
    const dimension = exerciseDimensions[exercises[index]?.mode || '']
    if (!dimension || row.correct === null) return
    const observations = evidence.get(dimension) || []
    observations.push({ correct: row.correct, at: row.createdAt })
    evidence.set(dimension, observations)
  })
  evidence.set('usage', uses.filter(row => row.successful !== null)
    .map(row => ({ at: row.createdAt, correct: row.successful === true })))
  const rows = Object.entries(dimensions).map(([key, label]) => ({ key, label, ...samples(evidence.get(key as Dimension) || []) }))
  const positive = (dimension: Dimension) => {
    const row = rows.find(row => row.key === dimension)
    return row?.recent[0]?.correct === true && row.positive >= 2
  }
  const latestReview = reviews.sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
  const hasUnderstanding = rows.some(row => row.key !== 'usage' && row.recent[0]?.correct) || (latestReview?.rating ?? 0) >= 3
  const recognition = positive('reading') || positive('listening')
  const recall = positive('recall') && positive('dictation')
  const successfulUses = uses.filter(row => row.scene.trim() && row.successful === true)
  const contexts = new Set(successfulUses.map(row => row.scene.trim()))
  const application = positive('grammar') && positive('usage') && contexts.size >= 2
  const firstUse = successfulUses.map(row => Date.parse(row.createdAt)).reduce((earliest, value) => Math.min(earliest, value), Infinity)
  const longTerm = contexts.size >= 3
    && successfulUses.some(row => Date.parse(row.createdAt) - firstUse >= 30 * 86400_000)
    && latestReview?.rating >= 3 && Date.parse(latestReview.createdAt) - firstUse >= 30 * 86400_000
  const stage = !hasUnderstanding ? 0 : !recognition ? 1 : !recall ? 2 : !application ? 3 : !longTerm ? 4 : 5
  return { stage, rows }
}

export async function refreshAbilityStage(itemId: string, database = db) {
  const { stage } = await abilityEvidence(itemId, database)
  const item = await database.knowledge.get(itemId)
  if (item && item.stage !== stage) await database.knowledge.update(itemId, { stage })
}
