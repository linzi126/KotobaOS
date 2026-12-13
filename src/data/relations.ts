import { db } from './db'
import { tables } from './model'

export const relationKinds = ['近义词', '反义词', '同音异义词', '词族', '派生词', '复合动词', '固定搭配', '易混淆语法', '相似表达', '场景关联', '例句关联'] as const
export type RelationKind = typeof relationKinds[number]

export async function addRelation(itemId: string, targetId: string, kind: RelationKind, database = db) {
  if (itemId === targetId || !relationKinds.includes(kind)) throw new Error('请选择其他词条和有效关系。')
  return database.transaction('rw', ['relations', 'knowledge'], async () => {
    if ((await database.knowledge.bulkGet([itemId, targetId])).some(item => !item)) throw new Error('其中一个词条已更新。')
    const links = database.table('relations')
    const existing = await links.where('itemId').equals(itemId).filter(row => row.targetId === targetId && row.kind === kind).first()
    if (existing) return
    await links.add(tables.relations.parse({ id: crypto.randomUUID(), itemId, targetId, kind }))
  })
}
