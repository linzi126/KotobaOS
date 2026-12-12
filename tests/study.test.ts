import 'fake-indexeddb/auto'
import { Rating } from 'ts-fsrs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { exportBackup, restoreBackup } from '../src/data/backup'
import { capture, KotobaDB } from '../src/data/db'
import { confirmCandidates, draft } from '../src/data/organize'
import { compareDictation } from '../src/data/dictation'
import { makePractice, recordPractice } from '../src/data/practice'
import { readStudyRound, resetStudyRound } from '../src/data/study'
import { commitReview, enrollExisting, getPlan, gradeDictation, nextCard, readStudyDraft, saveStudyDraft } from '../src/data/study'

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
})
