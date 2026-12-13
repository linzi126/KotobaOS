import { db } from './db'

const references = [
  'meanings', 'readings', 'examples', 'knowledgeTags', 'relations', 'encounters',
  'cards', 'reviews', 'exercises', 'attempts', 'mistakes', 'usages',
] as const

export async function deleteKnowledge(itemId: string, confirmation: string, database = db) {
  if (confirmation !== '删除') throw new Error('请先确认删除。')
  return database.transaction('rw', ['knowledge', 'sessions', ...references], async () => {
    if (!await database.knowledge.get(itemId)) throw new Error('知识点不存在。')
    const cardIds = new Set(await database.table('cards').where('itemId').equals(itemId).primaryKeys())
    await database.table('sessions').toCollection().filter(session => cardIds.has(session.state?.cardId)).delete()
    await database.table('relations').where('targetId').equals(itemId).delete()
    for (const name of references) await database.table(name).where('itemId').equals(itemId).delete()
    await database.knowledge.delete(itemId)
  })
}
