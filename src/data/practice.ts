import { db } from './db'
import { normalized } from './organize'
import type { KnowledgeItem } from './model'

export const practiceModes = {
  zhRecall: '中文释义 → 日语',
  jaRecall: '日语释义 → 日语',
  kana: '日语 → 假名',
  spelling: '假名 → 日语',
  cloze: '原文填空',
  expression: '情景表达',
} as const

export type PracticeMode = keyof typeof practiceModes

export function makePractice(item: KnowledgeItem, mode: PracticeMode) {
  switch (mode) {
    case 'zhRecall': return item.zh ? { prompt: item.zh, answers: [item.expression] } : undefined
    case 'jaRecall': return item.ja ? { prompt: item.ja, answers: [item.expression] } : undefined
    case 'kana': return item.kana ? { prompt: item.expression, answers: [item.kana] } : undefined
    case 'spelling': return item.kana && item.kana !== item.expression ? { prompt: item.kana, answers: [item.expression] } : undefined
    case 'cloze': {
      const context = item.context.trim()
      return context.includes(item.expression) && context !== item.expression
        ? { prompt: context.replaceAll(item.expression, '＿＿＿'), answers: [item.expression] }
        : undefined
    }
    case 'expression': return { prompt: '使用「' + item.expression + '」写一句适合当前场景的话。', answers: [] }
  }
}

export async function recordPractice(itemId: string, mode: PracticeMode, response: string, database = db) {
  return database.transaction('rw', ['knowledge', 'exercises', 'attempts', 'mistakes'], async () => {
    const item = await database.knowledge.get(itemId)
    const question = item && makePractice(item, mode)
    if (!item || !question || !response.trim()) throw new Error('题目已更新或答案为空。')
    const id = crypto.randomUUID()
    const attemptId = crypto.randomUUID()
    const createdAt = new Date().toISOString()
    const correct = question.answers.length ? question.answers.some(answer => normalized(answer) === normalized(response)) : null
    await database.table('exercises').add({ id, itemId, mode, ...question, explanation: item.zh || item.ja, createdAt })
    await database.table('attempts').add({ id: attemptId, itemId, exerciseId: id, response, correct, hints: 0, createdAt })
    if (correct === false) {
      const category = mode === 'kana' ? '假名错误' : mode === 'spelling' ? '汉字错误' : '主动回忆失败'
      await database.table('mistakes').add({ id: crypto.randomUUID(), itemId, attemptId, category, reason: '', retestIds: [], createdAt })
    }
    return { ...question, correct }
  })
}
