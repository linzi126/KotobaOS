import { refreshAbilityStage } from './ability'
import { db } from './db'
import { gradeDictation } from './study'

export type Variant = { mode: 'context-cloze' | 'kana-recall'; prompt: string; answer: string }

export async function variantForMistake(mistakeId: string, database = db): Promise<Variant | undefined> {
  const mistake = await database.table('mistakes').get(mistakeId)
  if (!mistake) return
  const item = await database.knowledge.get(mistake.itemId)
  if (!item) return
  const examples = await database.table('examples').where('itemId').equals(item.id).toArray()
  const attempted = await database.table('attempts').bulkGet([mistake.attemptId, ...mistake.retestIds])
  const exercises = await database.table('exercises').bulkGet(attempted.flatMap(attempt => attempt ? [attempt.exerciseId] : []))
  const seen = new Set(exercises.map(exercise => exercise?.prompt))
  const variants: Variant[] = examples.filter(example => example.ja !== item.expression && example.ja.includes(item.expression)).map(example => ({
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
  return database.transaction('rw', ['knowledge', 'examples', 'exercises', 'attempts', 'mistakes', 'reviews', 'usages'], async () => {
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
    await refreshAbilityStage(mistake.itemId, database)
    return correct
  })
}

export async function nextMistakeVariant(category: string, seen: Set<string>, database = db) {
  const table = database.table('mistakes')
  const collection = category
    ? table.where('[category+createdAt]').between([category, ''], [category, '\uffff'], true, true).reverse()
    : table.orderBy('createdAt').reverse()
  const recent = await collection.limit(200).toArray()
  const seenItems = new Set<string>()
  for (const mistake of recent) {
    if (seen.has(mistake.itemId) || seenItems.has(mistake.itemId)) continue
    seenItems.add(mistake.itemId)
    const attempts = await database.table('attempts').bulkGet(mistake.retestIds)
    if (attempts.at(-1)?.correct === true) continue
    const variant = await variantForMistake(mistake.id, database)
    if (variant) return { id: mistake.id as string, itemId: mistake.itemId as string, variant }
  }
}

export async function commonMistakeReasons(category: string, database = db) {
  const table = database.table('mistakes')
  const collection = category
    ? table.where('[category+createdAt]').between([category, ''], [category, '\uffff'], true, true).reverse()
    : table.orderBy('createdAt').reverse()
  const reasons = new Map<string, number>()
  const recent = await collection.limit(200).toArray()
  for (const row of recent) {
    const reason = String(row.reason || '').trim().normalize('NFKC')
    if (reason) reasons.set(reason, (reasons.get(reason) || 0) + 1)
  }
  return [...reasons.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)
}
