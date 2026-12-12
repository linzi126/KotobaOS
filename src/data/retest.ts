import { db } from './db'
import { gradeDictation } from './study'

export type Variant = { mode: 'context-cloze' | 'kana-recall'; prompt: string; answer: string }

export async function variantForMistake(mistakeId: string, database = db): Promise<Variant | undefined> {
  const mistake = await database.table('mistakes').get(mistakeId)
  if (!mistake) return
  const item = await database.knowledge.get(mistake.itemId)
  if (!item) return
  const examples = await database.table('examples').where('itemId').equals(item.id).toArray()
  const attempted = await database.table('attempts').bulkGet(mistake.retestIds)
  const exercises = await database.table('exercises').bulkGet(attempted.flatMap(attempt => attempt ? [attempt.exerciseId] : []))
  const seen = new Set(exercises.map(exercise => exercise?.prompt))
  const variants: Variant[] = examples.filter(example => example.ja.includes(item.expression)).map(example => ({
    mode: 'context-cloze',
    prompt: example.ja.split(item.expression).join('（　）'),
    answer: item.expression,
  }))
  if (item.kana && !gradeDictation(item.kana, item.expression, '')) {
    variants.push({ mode: 'kana-recall', prompt: item.kana, answer: item.expression })
  }
  return variants.find(variant => !seen.has(variant.prompt))
}

export async function saveRetest(mistakeId: string, variant: Variant, response: string, database = db) {
  if (!response.trim()) throw new Error('请先输入答案。')
  return database.transaction('rw', ['knowledge', 'examples', 'exercises', 'attempts', 'mistakes'], async () => {
    const mistakes = database.table('mistakes')
    const mistake = await mistakes.get(mistakeId)
    const expected = await variantForMistake(mistakeId, database)
    if (!mistake || !expected || expected.mode !== variant.mode || expected.prompt !== variant.prompt || expected.answer !== variant.answer) {
      throw new Error('该复测已记录或题目已变化，请重新打开。')
    }
    const exerciseId = crypto.randomUUID()
    const attemptId = crypto.randomUUID()
    const createdAt = new Date().toISOString()
    const correct = gradeDictation(response, expected.answer, '')
    await database.table('exercises').add({
      id: exerciseId, itemId: mistake.itemId, mode: expected.mode, prompt: expected.prompt,
      answers: [expected.answer], explanation: '将日语表达填回新的语境。', createdAt,
    })
    await database.table('attempts').add({ id: attemptId, itemId: mistake.itemId, exerciseId, correct, response, createdAt, hints: 0 })
    await mistakes.update(mistakeId, { retestIds: [...mistake.retestIds, attemptId] })
    return correct
  })
}
