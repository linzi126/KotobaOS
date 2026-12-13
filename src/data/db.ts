import Dexie, { type Table } from 'dexie'
import { indexedSearchFields, searchGrams } from './search-keys'
import type { Inbox, KnowledgeItem } from './model'

const initial = {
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

export class KotobaDB extends Dexie {
  declare inbox: Table<Inbox, string>
  declare knowledge: Table<KnowledgeItem, string>

  constructor(name = 'kotoba-os') {
    super(name)
    this.version(1).stores(initial)
    this.version(2).stores({ inbox: 'id,status,createdAt,[status+createdAt]' })
    this.version(3).stores({
      cards: initial.cards + ',[mode+due],[mode+state.state+due]',
      knowledge: initial.knowledge + ',createdAt',
    })
    this.version(4).stores({ mistakes: initial.mistakes + ',category,[category+createdAt]' })
    this.version(5).stores({
      knowledge: initial.knowledge + ',createdAt,encounters,*searchGrams',
      meanings: initial.meanings + ',*searchGrams',
    }).upgrade(async transaction => {
      for (const name of ['knowledge', 'meanings'] as const) {
        const fields = indexedSearchFields[name]
        await transaction.table(name).toCollection().modify(row => { row.searchGrams = searchGrams(row, fields) })
      }
    })
    this.version(6).stores({
      examples: initial.examples + ',*searchGrams',
      encounters: initial.encounters + ',*searchGrams',
    }).upgrade(async transaction => {
      for (const name of ['examples', 'encounters'] as const) {
        const fields = indexedSearchFields[name]
        await transaction.table(name).toCollection().modify(row => { row.searchGrams = searchGrams(row, fields) })
      }
    })
    for (const [name, fields] of Object.entries(indexedSearchFields)) {
      // Rebuild the derived index for regular saves, edits and backup restoration.
      const table = this.table(name)
      table.hook('creating', (_id, row) => { row.searchGrams = searchGrams(row, fields) })
      table.hook('updating', (changes, _id, row) => {
        if (fields.some(field => Object.hasOwn(changes, field))) {
          return { searchGrams: searchGrams({ ...row, ...changes }, fields) }
        }
      })
    }
  }
}

export const db = new KotobaDB()

export async function capture(raw: string, source = '', database = db) {
  if (!raw.trim()) throw new Error('请输入要收录的内容。')
  const now = new Date().toISOString()
  const id = crypto.randomUUID()
  await database.inbox.add({ id, raw, source: source.trim(), status: 'pending', createdAt: now, updatedAt: now })
  return id
}
