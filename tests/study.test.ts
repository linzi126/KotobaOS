import 'fake-indexeddb/auto'
import { abilityEvidence } from '../src/data/ability'
import { createExercise, submitExercise } from '../src/data/authored-practice'
import { saveRuby } from '../src/data/ruby'
import { commonMistakeReasons, nextMistakeVariant, saveRetest } from '../src/data/retest'
import { deleteKnowledge } from '../src/data/delete-knowledge'
import { addRelation } from '../src/data/relations'
import { Rating } from 'ts-fsrs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { exportBackup, restoreBackup } from '../src/data/backup'
import { capture, KotobaDB } from '../src/data/db'
import { confirmCandidates, draft } from '../src/data/organize'
import { answerHints, compareDictation } from '../src/data/dictation'
import { assessRetell, makePractice, recordPractice } from '../src/data/practice'
import { readStudyRound, resetStudyRound } from '../src/data/study'
import { commitReview, estimatedRetention, enrollExisting, getPlan, gradeDictation, nextCard, readStudyDraft, saveStudyDraft } from '../src/data/study'

let db: KotobaDB
const future = new Date('2030-01-05T03:00:00.000Z')
beforeEach(() => { db = new KotobaDB('test-study') })
afterEach(async () => { await db.delete() })

async function add(expression: string, kana = '', zh = '') {
  const id = await capture(expression, '工作', db)
  const candidate = { ...draft(expression, id, '工作'), kana, meanings: [{ zh, ja: '', qualifier: '' }] }
  const [itemId] = await confirmCandidates(id, [{ candidate }], 'manual', db)
  return itemId
}

describe('FSRS 学习闭环', () => {
  it('按类型建卡、限制关联卡泄题，并拒绝重复提交', async () => {
    await add('〜にほかならない')
    const itemId = await add('納期', 'のうき', '交期')
    const cards = db.table('cards')
    expect(await cards.count()).toBe(3)
    const dictation = (await nextCard('dictation', db, future))!
    expect(dictation.card.itemId).toBe(itemId)
    const result = await commitReview(dictation.card, { rating: Rating.Good, response: 'ノウキ。', hints: 0, retention: .9 }, db, future)
    expect(result.correct).toBe(true)
    expect(result.due > future.toISOString()).toBe(true)
    expect((await nextCard('recall', db, future))?.card.itemId).not.toBe(itemId)
    await expect(commitReview(dictation.card, { rating: Rating.Good, response: '納期', hints: 0, retention: .9 }, db, future)).rejects.toThrow('卡片已更新')
    expect(await db.table('reviews').count()).toBe(1)
    expect(await db.table('mistakes').count()).toBe(0)
  })

  it('听写错误自动进入重学，记录历史并可随备份恢复', async () => {
    await add('運用', 'うんよう')
    const { card } = (await nextCard('dictation', db, future))!
    const response = { cardId: card.id, answer: '運動', revealed: true, hints: 1 }
    await saveStudyDraft(response, db)
    expect(await readStudyDraft(db)).toEqual(response)
    const result = await commitReview(card, { rating: Rating.Easy, response: response.answer, hints: 1, retention: .9, minutes: 9 }, db, future)
    expect(result).toMatchObject({ correct: false, rating: Rating.Again, completed: 1 })
    expect(await readStudyRound('dictation', 9, db)).toBe(1)
    expect(await readStudyRound('recall', 9, db)).toBe(0)
    expect(await readStudyRound('dictation', 15, db)).toBe(0)
    expect(await readStudyDraft(db)).toBeUndefined()
    expect(await db.table('mistakes').count()).toBe(1)
    expect(await nextCard('dictation', db, future)).toBeUndefined()
    const retest = await nextCard('dictation', db, new Date(result.due))
    expect(retest?.card.id).toBe(card.id)
    const backup = await exportBackup(db)
    const target = new KotobaDB('test-study-restored')
    try {
      await restoreBackup(backup, target)
      expect((await exportBackup(target)).tables).toEqual(backup.tables)
      expect(await readStudyRound('dictation', 9, target)).toBe(1)
      await resetStudyRound('dictation', 9, target)
      expect(await readStudyRound('dictation', 9, target)).toBe(0)
    } finally { await target.delete() }
  })

  it('对齐最接近的表记并识别漏写、多写、替换', () => {
    expect(compareDictation('うよ', '運用', 'うんよう')?.filter(row => row.kind !== 'same'))
      .toEqual([{ kind: 'missing', expected: 'ん', actual: '' }, { kind: 'missing', expected: 'う', actual: '' }])
    expect(compareDictation('運動', '運用', 'うんよう')?.filter(row => row.kind !== 'same'))
      .toEqual([{ kind: 'wrong', expected: '用', actual: '動' }])
    expect(compareDictation('運用語', '運用', '')?.filter(row => row.kind !== 'same'))
      .toEqual([{ kind: 'extra', expected: '', actual: '語' }])
  })

  it('已有知识补卡幂等，队列遵循新知识上限', async () => {
    await add('見直す')
    await db.table('cards').clear()
    expect(await enrollExisting(db, future)).toBe(2)
    expect(await enrollExisting(db, future)).toBe(0)
    expect(await nextCard('recall', db, future, 0)).toBeUndefined()
    expect(await getPlan('recall', 5, db, future)).toMatchObject({ due: 1, budget: 10, today: 0 })
    expect(gradeDictation('ばら ばら！', 'バラバラ', '')).toBe(true)
    expect(gradeDictation('きょう', '今日', '')).toBe(false)
  })
})

describe('专项练习', () => {
  it('只生成有素材的题目，客观错题入库，主观答案无自动评分', async () => {
    const itemId = await add('納期', 'のうき', '交期')
    const item = (await db.knowledge.get(itemId))!
    expect(makePractice(item, 'jaRecall')).toBeUndefined()
    expect(makePractice({ ...item, context: '納期を確認します。' }, 'cloze')?.prompt).toBe('＿＿＿を確認します。')
    expect((await recordPractice(itemId, 'kana', 'ノウキ', db)).correct).toBe(true)
    expect((await recordPractice(itemId, 'spelling', '時期', db)).correct).toBe(false)
    expect((await recordPractice(itemId, 'expression', '納期を守ります。', db)).correct).toBeNull()
    expect(await db.table('mistakes').count()).toBe(1)
    expect(await db.table('attempts').count()).toBe(3)
  })
  it('从真实例句生成听写和听力填空，保存逐字判分和释义自评', async () => {
    const itemId = await add('納期', 'のうき', '交期')
    await db.table('examples').add({ id: 'example', itemId, ja: '納期を確認します。', zh: '确认交期。', source: '工作' })
    const item = (await db.knowledge.get(itemId))!
    expect(makePractice({ ...item, kind: 'grammar', expression: '～にほかならない' }, 'grammarCloze', ['努力の結果にほかならない。'])).toMatchObject({ prompt: '努力の結果＿＿＿。', answers: ['にほかならない'] })
    expect(makePractice({ ...item, collocations: ['納期を守る'] }, 'collocation')?.audio).toBe('納期を守る')
    expect(makePractice({ ...item, kind: 'context', context: '納期は明日です。資料を確認します。' }, 'passage')?.audio).toContain('資料')
    expect((await recordPractice(itemId, 'listeningCloze', '納期', db)).correct).toBe(true)
    const result = await recordPractice(itemId, 'sentence', '納期を確認します', db)
    expect(result.correct).toBe(true)
    expect((await recordPractice(itemId, 'sentence', '納期を確認した', db)).differences?.some(change => change.kind !== 'same')).toBe(true)
    expect((await recordPractice(itemId, 'zhMeaning', '交货日期', db))).toMatchObject({ correct: null, reference: '交期' })
    expect(await db.table('mistakes').count()).toBe(1)
  })

  it('专项回忆只更新到期的同类卡，重复答题仍保存作答', async () => {
    const itemId = await add('納期', 'のうき', '交期')
    const first = await recordPractice(itemId, 'zhRecall', '納期', db)
    expect(first.nextReview).toBeTruthy()
    expect((await recordPractice(itemId, 'zhRecall', '予定', db)).nextReview).toBeUndefined()
    expect(await db.table('reviews').count()).toBe(1)
    expect(await db.table('attempts').count()).toBe(2)
    const card = await db.table('cards').where('[itemId+mode]').equals([itemId, 'recall']).first()
    expect(card?.due).toBe(first.nextReview)
    await recordPractice(itemId, 'zhMeaning', '交期', db)
    expect(await db.table('reviews').count()).toBe(1)
  })

  it('听写逐级提示进入错题作答，语法听写只使用包含目标形式的素材', async () => {
    expect(answerHints('「𠮷」')).toEqual(['字数（不含标点）：1'])
    expect(answerHints('納期。')).toEqual(['开头：納', '字数（不含标点）：2'])
    const word = await add('納期', 'のうき')
    const correct = await recordPractice(word, 'wordDictation', 'ノウキ。', db)
    expect(correct).toMatchObject({ correct: true, answers: ['納期', 'のうき'] })
    const wrong = await recordPractice(word, 'wordDictation', '期限', db, { hints: 2 })
    expect(wrong.correct).toBe(false)
    expect(await db.table('attempts').get(wrong.attemptId)).toMatchObject({ correct: false, hints: 2 })
    expect(await db.table('mistakes').where('itemId').equals(word).first()).toMatchObject({ attemptId: wrong.attemptId })
    await expect(recordPractice(word, 'wordDictation', '期限', db, { hints: 3 })).rejects.toThrow('提示次数无效')
    expect(await db.table('attempts').count()).toBe(2)

    const grammar = await add('～にほかならない')
    const item = (await db.knowledge.get(grammar))!
    expect(makePractice(item, 'grammarDictation', ['明日は休みです。'])).toBeUndefined()
    const source = 'これは努力の結果にほかならない。'
    await db.table('examples').add({ id: 'grammar-example', itemId: grammar, ja: source, zh: '', source: '工作' })
    expect(await recordPractice(grammar, 'grammarDictation', source, db)).toMatchObject({ audio: source, correct: true })
  })

  it('复述参照原文自评，保留旧格式作答及新的自评而不影响客观数据', async () => {
    const itemId = await add('納期', 'のうき')
    const source = '納期が来週に変わりました。'
    await db.table('examples').add({ id: 'retell-example', itemId, ja: source, zh: '', source: '工作' })
    const answer = '来週までに提出することになりました。'
    const result = await recordPractice(itemId, 'retell', answer, db)
    expect(result).toMatchObject({ correct: null, reference: source, answers: [] })
    expect(result.differences).toBeUndefined()
    await assessRetell(result.attemptId, 'main-points', db)
    const objective = await recordPractice(itemId, 'kana', 'のうき', db)
    await expect(assessRetell(objective.attemptId, 'partial', db)).rejects.toThrow('找不到复述记录')
    expect(await db.table('reviews').count()).toBe(0)
    expect(await db.table('mistakes').count()).toBe(0)
    expect((await abilityEvidence(itemId, db)).rows.find(row => row.key === 'speaking')?.recent).toEqual([])
    const backup = await exportBackup(db)
    const target = new KotobaDB('retell-restored')
    try {
      await restoreBackup(backup, target)
      expect(await target.table('attempts').get(result.attemptId)).toMatchObject({ response: answer, retellAssessment: 'main-points', correct: null })
      expect(await target.table('attempts').get(objective.attemptId)).not.toHaveProperty('retellAssessment')
    } finally { await target.delete() }
  })

})


it('按有证据的维度更新阶段，失败会降级，缺少测试维度保持未评估', async () => {
  const itemId = await add('納期', 'のうき', '交期')
  expect((await abilityEvidence(itemId, db)).stage).toBe(0)
  await recordPractice(itemId, 'kana', 'のうき', db)
  expect((await db.knowledge.get(itemId))?.stage).toBe(1)
  await recordPractice(itemId, 'kana', 'のうき', db)
  expect((await db.knowledge.get(itemId))?.stage).toBe(2)
  expect((await abilityEvidence(itemId, db)).rows.find(row => row.key === 'speaking')?.recent).toEqual([])
  await new Promise(resolve => setTimeout(resolve, 5))
  await recordPractice(itemId, 'kana', 'きげん', db)
  expect((await db.knowledge.get(itemId))?.stage).toBe(0)
})


it('自编语序题拒绝不完整片段，错误记录及模板可备份', async () => {
  const itemId = await add('確認', 'かくにん')
  const id = await createExercise({ itemId, mode: 'ordering', prompt: '排列确认交期的表达',
    options: ['納期を', '確認', 'します。'], answers: [], explanation: '宾语在动词之前。' }, db)
  await expect(submitExercise(id, ['確認', 'します。'], db)).rejects.toThrow('完整')
  expect((await submitExercise(id, ['確認', '納期を', 'します。'], db)).correct).toBe(false)
  expect((await submitExercise(id, ['納期を', '確認', 'します。'], db)).correct).toBe(true)
  expect(await db.table('mistakes').count()).toBe(1)
  expect((await exportBackup(db)).tables.exercises[0].authored).toMatchObject({ format: 'order', reference: '納期を確認します。' })
})

it('学习计划按真实错题下调新卡目标，并优先提示频繁遇见的词', async () => {
  await add('資料', 'しりょう')
  const itemId = await add('納期', 'のうき')
  await db.knowledge.update(itemId, { encounters: 7 })
  expect((await nextCard('recall', db, future))?.card.itemId).toBe(itemId)
  await db.table('settings').put({ id: 'study-preferences', value: { newItems: 10 } })
  for (let index = 0; index < 5; index++) await recordPractice(itemId, 'kana', 'きげん', db)
  expect(await getPlan('recall', 5, db, new Date())).toMatchObject({ newLimit: 5, accuracy: 0 })
})


it('词条与例句注音可恢复，拒绝与原文不一致的分段', async () => {
  const itemId = await add('納期', 'のうき')
  await saveRuby(itemId, '納期', [{ text: '納期', reading: 'ノウキ' }], db)
  await expect(saveRuby(itemId, '納期を守る。', [{ text: '期限', reading: 'きげん' }], db)).rejects.toThrow('完整保留')
  await saveRuby(itemId, '納期を守る。', [{ text: '納期', reading: 'のうき' }, { text: 'を守る。', reading: '' }], db)
  const restored = new KotobaDB('test-ruby-restore')
  try {
    await restoreBackup(await exportBackup(db), restored)
    expect(await restored.knowledge.get(itemId)).toMatchObject({
      kana: 'のうき', annotations: [{ text: '納期を守る。', parts: [{ text: '納期', reading: 'のうき' }, { text: 'を守る。', reading: '' }] }],
    })
  } finally { await restored.delete() }
})


it('同类错题队列按词条去重，成功复测后停止重复推荐', async () => {
  const itemId = await add('納期', 'のうき', '交期')
  await recordPractice(itemId, 'zhRecall', '資料', db)
  const original = await db.table('mistakes').where('itemId').equals(itemId).first()
  await db.table('mistakes').update(original.id, { reason: '记混释义' })
  expect(await commonMistakeReasons('主动回忆失败', db)).toEqual([['记混释义', 1]])
  const next = (await nextMistakeVariant('主动回忆失败', new Set(), db))!
  expect(next.itemId).toBe(itemId)
  expect(next.variant.prompt).toBe('のうき')
  expect(await saveRetest(next.id, next.variant, '納期', db)).toBe(true)
  expect(await nextMistakeVariant('主动回忆失败', new Set(), db)).toBeUndefined()
})


it('保持率只计入可用的已复习卡，自编听音题使用当前词条', async () => {
  const itemId = await add('納期', 'のうき', '交期')
  expect(await estimatedRetention(db, future)).toEqual({ count: 0, value: null })
  const draft = { itemId, mode: 'audioRecognition' as const, prompt: '选出听到的词', options: ['納期', '期限'], answers: ['期日'], explanation: '' }
  await expect(createExercise(draft, db)).rejects.toThrow('与选项相符')
  await expect(createExercise({ ...draft, answers: ['期限'] }, db)).rejects.toThrow('当前词条')
  const id = await createExercise({ ...draft, answers: ['納期'] }, db)
  expect(await db.table('exercises').get(id)).toMatchObject({ authored: { audio: '納期' } })
  expect((await submitExercise(id, '納期', db)).correct).toBe(true)
  const task = (await nextCard('recall', db, future))!
  await commitReview(task.card, { rating: Rating.Good, response: '納期', hints: 0, retention: .9 }, db, future)
  const result = await estimatedRetention(db, future)
  expect(result.count).toBe(1)
  expect(result.value).toBeCloseTo(1)
})


it('确认后事务删除关联学习数据，保留其他词条与原文', async () => {
  const itemId = await add('納期', 'のうき', '交期')
  const other = await add('期限', 'きげん', '期限')
  await addRelation(other, itemId, '近义词', db)
  await recordPractice(itemId, 'zhRecall', '資料', db)
  await expect(deleteKnowledge(itemId, '', db)).rejects.toThrow('请先确认')
  expect(await db.knowledge.count()).toBe(2)
  await deleteKnowledge(itemId, '删除', db)
  expect(await db.knowledge.count()).toBe(1)
  expect(await db.inbox.count()).toBe(2)
  const backup = await exportBackup(db)
  expect(backup.tables.relations).toHaveLength(0)
  expect(backup.tables.mistakes).toHaveLength(0)
  expect(backup.tables.reviews).toHaveLength(0)
  expect(backup.tables.cards.every(row => row.itemId === other)).toBe(true)
})
