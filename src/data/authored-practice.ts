import type { z } from 'zod'
import { db } from './db'
import { normalized } from './organize'
import { tables } from './model'
import { refreshAbilityStage } from './ability'

export const authoredModes = {
  audioRecognition: '听音辨词',
  grammarChoice: '语法接续或辨析',
  collocationChoice: '固定搭配',
  synonymChoice: '近义词辨析',
  ordering: '语序排列',
  correction: '错误表达纠正',
  scenario: '情景填空',
} as const
export type AuthoredMode = keyof typeof authoredModes
export type SavedExercise = z.infer<typeof tables.exercises>

export function isChoiceMode(mode: AuthoredMode) {
  return mode.endsWith('Choice') || mode === 'audioRecognition'
}

type Draft = Pick<SavedExercise, 'itemId' | 'prompt' | 'answers' | 'explanation'> & {
  mode: AuthoredMode
  options: string[]
}

export async function createExercise(draft: Draft, database = db) {
  const { itemId, mode } = draft
  const prompt = draft.prompt.trim()
  const explanation = draft.explanation.trim()
  if (!Object.hasOwn(authoredModes, mode) || !prompt) throw new Error('请填写题目并选择题型。')
  const options = draft.options.map(value => value.trim()).filter(Boolean)
  const format = mode === 'ordering' ? 'order' : isChoiceMode(mode) ? 'choice' : 'text'
  let answers = draft.answers.map(value => value.trim()).filter(Boolean)
  if (format === 'order') {
    if (options.length < 2 || options.length > 12 || new Set(options).size < 2) throw new Error('语序题需要 2 至 12 个片段，按正确顺序逐行填写。')
    answers = [JSON.stringify(options)]
  } else if (format === 'choice') {
    if (options.length < 2 || options.length > 6 || new Set(options.map(normalized)).size !== options.length) throw new Error('选择题需要 2 至 6 个互不重复的选项。')
    const answer = options.find(option => answers.length === 1 && normalized(option) === normalized(answers[0]))
    if (!answer) throw new Error('请填写一个与选项相符的正确答案。')
    answers = [answer]
  } else if (!answers.length) {
    throw new Error('请至少填写一个可接受答案。')
  }
  const exercise = tables.exercises.parse({
    id: crypto.randomUUID(), itemId, createdAt: new Date().toISOString(), mode, prompt, answers, explanation,
    authored: { format, options: format === 'text' ? [] : options, reference: format === 'order' ? options.join('') : answers.join(' / ') },
  })
  return database.transaction('rw', ['knowledge', 'exercises'], async () => {
    const item = await database.knowledge.get(itemId)
    if (!item) throw new Error('词条已更新，请重新打开。')
    if (mode === 'audioRecognition') {
      if (normalized(answers[0]) !== normalized(item.expression)) throw new Error('听音辨词的正确选项须为当前词条的日语表达。')
      exercise.authored!.audio = item.expression
    }
    await database.table('exercises').add(exercise)
    return exercise.id
  })
}

export async function submitExercise(id: string, response: string | string[], database = db) {
  return database.transaction('rw', ['knowledge', 'exercises', 'attempts', 'mistakes', 'reviews', 'usages'], async () => {
    const exercise = await database.table<SavedExercise>('exercises').get(id)
    if (!exercise?.authored) throw new Error('找不到该练习。')
    const { format, options, reference } = exercise.authored
    let correct: boolean
    let storedResponse: string
    if (format === 'order') {
      if (!Array.isArray(response) || response.length !== options.length
        || JSON.stringify([...response].sort()) !== JSON.stringify([...options].sort())) throw new Error('请完整排列给定片段。')
      correct = JSON.stringify(response) === exercise.answers[0]
      storedResponse = response.join('')
    } else {
      if (typeof response !== 'string' || !response.trim() || (format === 'choice' && !options.includes(response))) throw new Error('请输入有效答案。')
      correct = exercise.answers.some(answer => normalized(answer) === normalized(response))
      storedResponse = response
    }
    const input = {
      id: crypto.randomUUID(), itemId: exercise.itemId, exerciseId: id,
      response: storedResponse, correct, hints: 0, createdAt: new Date().toISOString(),
    }
    await database.table('attempts').add(tables.attempts.parse(input))
    if (!correct) await database.table('mistakes').add(tables.mistakes.parse({
      id: crypto.randomUUID(), itemId: input.itemId, attemptId: input.id,
      category: authoredModes[exercise.mode as AuthoredMode], reason: '', retestIds: [], createdAt: input.createdAt,
    }))
    await refreshAbilityStage(input.itemId, database)
    return { correct, reference, explanation: exercise.explanation }
  })
}
