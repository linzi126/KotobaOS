import { answerHints, gradeDictation, compareDictation } from './dictation'
import { refreshAbilityStage } from './ability'
import { db } from './db'
import { normalized } from './organize'
import { schedulePracticeRecall } from './study'
import { retellAssessment, type KnowledgeItem, type RetellAssessment } from './model'

export const listeningModes = {
  wordDictation: '单词与短语听写',
  collocation: '固定搭配听写',
  grammarDictation: '语法听写',
  sentence: '例句听写',
  passage: '短文听写',
  listeningCloze: '听力填空',
  retell: '听后复述',
} as const

export const practiceModes = {
  zhMeaning: '日语 → 中文释义（自评）',
  jaMeaning: '日语 → 日语释义（自评）',
  zhRecall: '中文释义 → 日语',
  jaRecall: '日语释义 → 日语',
  kana: '日语 → 假名',
  spelling: '假名 → 日语',
  ...listeningModes,
  grammarCloze: '语法填空',
  cloze: '原文填空',
  expression: '情景表达',
} as const

export type PracticeMode = keyof typeof practiceModes

type Question = {
  prompt: string
  answers: string[]
  audio?: string
  reference?: string
  alternateReading?: string
}

const grammarExpression = (expression: string) => expression.replace(/^[〜～~]+|[〜～~]+$/gu, '').trim()

function contextCloze(expression: string, context: string) {
  return expression && context.includes(expression) && context !== expression
    ? context.replaceAll(expression, '＿＿＿')
    : undefined
}

export function makePractice(item: KnowledgeItem, mode: PracticeMode, examples: string[] = []): Question | undefined {
  const context = item.context.trim()
  switch (mode) {
    case 'zhMeaning': return item.zh ? { prompt: '写出「' + item.expression + '」的中文释义。', answers: [], reference: item.zh } : undefined
    case 'jaMeaning': return item.ja ? { prompt: '用日语解释「' + item.expression + '」。', answers: [], reference: item.ja } : undefined
    case 'zhRecall': return item.zh ? { prompt: item.zh, answers: [item.expression] } : undefined
    case 'jaRecall': return item.ja ? { prompt: item.ja, answers: [item.expression] } : undefined
    case 'kana': return item.kana ? { prompt: item.expression, answers: [item.kana] } : undefined
    case 'spelling': return item.kana && item.kana !== item.expression ? { prompt: item.kana, answers: [item.expression] } : undefined
    case 'wordDictation': return item.kind === 'word' || item.kind === 'phrase'
      ? { prompt: '听音后写出单词或短语', audio: item.expression, answers: [item.expression], alternateReading: item.kana }
      : undefined
    case 'collocation': {
      const audio = item.collocations.find(value => value.trim())
      return audio ? { prompt: '听音后写出固定搭配', audio, answers: [audio] } : undefined
    }
    case 'sentence': {
      const audio = examples.find(value => value.trim())
      return audio ? { prompt: '听音后写出完整例句', audio, answers: [audio] } : undefined
    }
    case 'grammarDictation': {
      if (item.kind !== 'grammar') return
      const form = grammarExpression(item.expression)
      const audio = [context, ...examples].map(value => value.trim())
        .find(value => value.length <= 256 && value !== item.expression && contextCloze(form, value))
      return audio ? { prompt: '听音后写出包含语法点的完整句子', audio, answers: [audio] } : undefined
    }
    case 'passage': return item.kind === 'context' && context.length <= 256 && context.split(/[。！？]/u).filter(line => line.trim()).length >= 2
      ? { prompt: '听音后写出这段短文', audio: context, answers: [context] }
      : undefined
    case 'retell': {
      const audio = [...examples, context].map(value => value.trim()).find(value =>
        value !== item.expression && value.length <= 256 && /[。！？]/u.test(value) && /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(value))
      return audio ? { prompt: '听完后，用自己的日语复述原文要点。', audio, answers: [], reference: audio } : undefined
    }
    case 'grammarCloze':
    case 'listeningCloze':
    case 'cloze': {
      if (mode === 'grammarCloze' && item.kind !== 'grammar') return
      const expression = item.kind === 'grammar'
        ? grammarExpression(item.expression)
        : item.expression
      for (const source of [context, ...examples]) {
        const prompt = contextCloze(expression, source)
        if (prompt) return { prompt, answers: [expression], audio: mode === 'listeningCloze' ? source : undefined }
      }
      return
    }
    case 'expression': return { prompt: '使用「' + item.expression + '」写一句适合当前场景的话。', answers: [], reference: examples[0] || context }
  }
}

export async function practiceExamples(itemId: string, database = db) {
  const rows = await database.table<{ ja: string }>('examples').where('itemId').equals(itemId).toArray()
  return rows.map(row => row.ja)
}

export function usesPracticeExamples(mode: PracticeMode) {
  return ['sentence', 'cloze', 'grammarCloze', 'grammarDictation', 'listeningCloze', 'retell', 'expression'].includes(mode)
}

export async function recordPractice(itemId: string, mode: PracticeMode, response: string, database = db,
  { hints = 0, expected }: { hints?: number; expected?: Question } = {}) {
  return database.transaction('rw', ['knowledge', 'examples', 'exercises', 'attempts', 'mistakes', 'cards', 'reviews', 'settings', 'usages'], async () => {
    const item = await database.knowledge.get(itemId)
    const question = item && makePractice(item, mode, usesPracticeExamples(mode) ? await practiceExamples(itemId, database) : [])
    if (!item || !question || !response.trim() || (expected && JSON.stringify(question) !== JSON.stringify(expected))) {
      throw new Error('题目已更新或答案为空。')
    }
    const id = crypto.randomUUID()
    const attemptId = crypto.randomUUID()
    const now = new Date()
    const createdAt = now.toISOString()
    const correct = question.answers.length ? question.answers.some(answer => question.audio
      ? gradeDictation(response, answer, question.alternateReading || '')
      : normalized(answer) === normalized(response)) : null
    const alternative = question.alternateReading
    const answers = alternative && !question.answers.includes(alternative) ? [...question.answers, alternative] : question.answers
    const differences = correct === false && question.audio ? compareDictation(response, answers[0], alternative || '') : undefined
    if (!Number.isInteger(hints) || hints < 0 || hints > answerHints(answers[0] || '').length) throw new Error('提示次数无效。')
    await database.table('exercises').add({ id, itemId, mode, prompt: question.prompt, answers, explanation: question.reference || item.zh || item.ja, createdAt })
    await database.table('attempts').add({ id: attemptId, itemId, exerciseId: id, response, correct, hints, createdAt })
    if (correct === false) {
      const category = mode === 'kana' ? '假名错误' : mode === 'spelling' ? '汉字错误' : mode === 'grammarCloze' ? '语法填空错误' : question.audio ? '听写错误' : '主动回忆失败'
      await database.table('mistakes').add({ id: crypto.randomUUID(), itemId, attemptId, category, reason: '', retestIds: [], createdAt })
    }
    const nextReview = correct !== null && ['zhRecall', 'jaRecall', 'cloze', 'grammarCloze'].includes(mode)
      ? await schedulePracticeRecall(itemId, correct, database, now)
      : undefined
    if (correct !== null) await refreshAbilityStage(itemId, database)
    return { ...question, answers, attemptId, correct, differences, nextReview }
  })
}

export async function assessRetell(attemptId: string, assessment: RetellAssessment, database = db) {
  const value = retellAssessment.parse(assessment)
  await database.transaction('rw', ['attempts', 'exercises'], async () => {
    const attempts = database.table<{ exerciseId: string; correct: boolean | null; retellAssessment?: RetellAssessment }>('attempts')
    const attempt = await attempts.get(attemptId)
    const exercise = attempt && await database.table('exercises').get(attempt.exerciseId)
    if (attempt?.correct !== null || exercise?.mode !== 'retell') throw new Error('找不到复述记录。')
    await attempts.update(attemptId, { retellAssessment: value })
  })
}
