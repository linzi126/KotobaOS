import Dexie, { type Table, type Transaction } from 'dexie'
import { convertLegacy, type LegacyTables } from './legacy'
import type { Entry, ReviewLog, Scene, Story } from './schema'
import { indexedSearchFields, searchGrams } from './search-keys'

// v1–v6 是旧版的表结构，保留原样，旧数据不删除也不覆盖；v7 新增场景、表达和复习记录。
const legacyStores = {
  inbox: 'id,status,createdAt',
  knowledge: 'id,expression,kana,kind,stage,updatedAt',
  meanings: 'id,itemId',
  readings: 'id,itemId,kana',
  examples: 'id,itemId',
  tags: 'id,[dimension+label],parentId',
  knowledgeTags: 'id,itemId,tagId,meaningId,[itemId+tagId]',
  relations: 'id,itemId,targetId',
  encounters: 'id,itemId,createdAt',
  cards: 'id,itemId,due,mode,[itemId+mode]',
  reviews: 'id,itemId,cardId,createdAt',
  exercises: 'id,itemId',
  attempts: 'id,itemId,exerciseId,createdAt',
  mistakes: 'id,itemId,attemptId,createdAt',
  usages: 'id,itemId,createdAt',
  sessions: 'id,updatedAt',
  settings: 'id',
  imports: 'id,createdAt',
}
export const legacyTableNames = ['knowledge', 'meanings', 'examples', 'encounters', 'tags', 'knowledgeTags', 'cards', 'reviews'] as const

export type Setting = { id: string; value: unknown }
export type LegacyInbox = { id: string; raw: string; source: string; status: string; createdAt: string; updatedAt: string }

export async function migrateLegacy(transaction: Transaction, now = new Date()) {
  const entries = transaction.table('entries')
  if (await entries.count()) return
  const tables: LegacyTables = {}
  for (const name of legacyTableNames) tables[name] = await transaction.table(name).toArray()
  if (!tables.knowledge?.length) return
  const result = convertLegacy(tables, now)
  await transaction.table('scenes').bulkPut(result.scenes)
  await entries.bulkPut(result.entries)
  await transaction.table('reviewLog').bulkPut(result.reviews)
  await transaction.table('settings').put({
    id: 'legacy-migration',
    value: { at: now.toISOString(), entries: result.entries.length, scenes: result.scenes.length, reviews: result.reviews.length, skipped: result.skipped },
  })
}

export class KotobaDB extends Dexie {
  declare scenes: Table<Scene, string>
  declare entries: Table<Entry, string>
  declare reviewLog: Table<ReviewLog, string>
  declare stories: Table<Story, string>
  declare settings: Table<Setting, string>
  declare inbox: Table<LegacyInbox, string>

  constructor(name = 'kotoba-os') {
    super(name)
    this.version(1).stores(legacyStores)
    this.version(2).stores({ inbox: 'id,status,createdAt,[status+createdAt]' })
    this.version(3).stores({
      cards: legacyStores.cards + ',[mode+due],[mode+state.state+due]',
      knowledge: legacyStores.knowledge + ',createdAt',
    })
    this.version(4).stores({ mistakes: legacyStores.mistakes + ',category,[category+createdAt]' })
    this.version(5).stores({
      knowledge: legacyStores.knowledge + ',createdAt,encounters,*searchGrams',
      meanings: legacyStores.meanings + ',*searchGrams',
    }).upgrade(async transaction => {
      for (const name of ['knowledge', 'meanings'] as const) {
        const fields = indexedSearchFields[name]
        await transaction.table(name).toCollection().modify(row => { row.searchGrams = searchGrams(row, fields) })
      }
    })
    this.version(6).stores({
      examples: legacyStores.examples + ',*searchGrams',
      encounters: legacyStores.encounters + ',*searchGrams',
    }).upgrade(async transaction => {
      for (const name of ['examples', 'encounters'] as const) {
        const fields = indexedSearchFields[name]
        await transaction.table(name).toCollection().modify(row => { row.searchGrams = searchGrams(row, fields) })
      }
    })
    this.version(7).stores({
      scenes: 'id,group,order',
      entries: 'id,due,createdAt,updatedAt,kind,*sceneIds,text',
      reviewLog: 'id,entryId,createdAt',
    }).upgrade(transaction => migrateLegacy(transaction))
    // v8 新增场景文章，原有表不变。
    this.version(8).stores({ stories: 'id,sceneId,updatedAt' })
  }
}

export const db = new KotobaDB()
