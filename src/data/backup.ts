import { z } from 'zod'
import { db, type KotobaDB } from './db'
import { tables, type Row, type TableName } from './model'
import { indexedSearchFields } from './search-keys'

const names = Object.keys(tables) as TableName[]
const envelope = z.strictObject({
  format: z.literal('kotoba-os'),
  version: z.literal(1),
  exportedAt: z.iso.datetime(),
  tables: z.record(z.string(), z.array(z.unknown())),
})
type Dataset = Record<TableName, Row[]>
export type Backup = Omit<z.infer<typeof envelope>, 'tables'> & { tables: Dataset }

export function parseBackup(value: unknown): Backup {
  const file = envelope.parse(value)
  if (Object.keys(file.tables).length !== names.length) throw new Error('备份数据表不完整。')
  const data = {} as Dataset
  for (const name of names) {
    const rows = file.tables[name]
    if (!Array.isArray(rows)) throw new Error('缺少数据表 ' + name)
    data[name] = rows.map((row, index) => {
      const result = tables[name].safeParse(row)
      if (!result.success) throw new Error(name + ' 第 ' + (index + 1) + ' 行无效。')
      return result.data
    })
    if (new Set(data[name].map(row => row.id)).size !== rows.length) throw new Error(name + ' 含重复 ID。')
  }

  const byId = Object.fromEntries(names.map(name => [name, new Map(data[name].map(row => [row.id, row]))])) as Record<TableName, Map<string, Row>>
  function requireRow(name: TableName, value: unknown, itemId?: unknown) {
    const row = typeof value === 'string' ? byId[name].get(value) : undefined
    if (!row || (itemId !== undefined && row.itemId !== itemId)) throw new Error('备份存在无效关联 · ' + name)
  }
  for (const name of names) {
    for (const row of data[name]) {
      if ('itemId' in row) requireRow('knowledge', row.itemId)
    }
  }
  for (const row of data.tags) {
    const visited = new Set([row.id])
    let parent = row.parentId
    while (parent !== null) {
      requireRow('tags', parent)
      const target = byId.tags.get(parent as string)!
      if (visited.has(target.id) || target.dimension !== row.dimension) throw new Error('备份存在无效标签层级。')
      visited.add(target.id)
      parent = target.parentId
    }
  }
  for (const row of data.knowledgeTags) {
    requireRow('tags', row.tagId)
    if (row.meaningId !== null) requireRow('meanings', row.meaningId, row.itemId)
  }
  for (const row of data.relations) requireRow('knowledge', row.targetId)
  for (const row of data.reviews) requireRow('cards', row.cardId, row.itemId)
  for (const row of data.attempts) requireRow('exercises', row.exerciseId, row.itemId)
  for (const row of data.mistakes) {
    requireRow('attempts', row.attemptId, row.itemId)
    for (const id of row.retestIds as string[]) requireRow('attempts', id, row.itemId)
  }
  return { ...file, tables: data }
}

function portableRow(name: TableName, row: Row) {
  if (!Object.hasOwn(indexedSearchFields, name)) return row
  const { searchGrams: _derived, ...data } = row
  return data
}

export async function exportBackup(database = db): Promise<Backup> {
  return database.transaction('r', names, async () => {
    const entries = await Promise.all(names.map(async name => [name, (await database.table<Row>(name).toArray()).map(row => portableRow(name, row))]))
    return parseBackup({ format: 'kotoba-os', version: 1, exportedAt: new Date().toISOString(), tables: Object.fromEntries(entries) })
  })
}

function canonical(row: Row) {
  return JSON.stringify(row, (_, value: unknown) => {
    if (!value || Array.isArray(value) || typeof value !== 'object') return value
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
  })
}

export async function restoreBackup(input: unknown, database: KotobaDB = db) {
  const backup = parseBackup(input)
  return database.transaction('rw', names, async () => {
    let added = 0
    let identical = 0
    for (const name of names) {
      const rows = backup.tables[name]
      const table = database.table<Row, string>(name)
      for (let start = 0; start < rows.length; start += 1000) {
        const batch = rows.slice(start, start + 1000)
        const existing = await table.bulkGet(batch.map(row => row.id))
        const additions = batch.filter((row, index) => {
          const current = existing[index]
          if (!current) return true
          if (canonical(portableRow(name, current)) !== canonical(row)) throw new Error(name + ' 中有同 ID 的不同内容，合并已取消。')
          identical++
          return false
        })
        await table.bulkAdd(additions)
        added += additions.length
      }
    }
    return { added, identical }
  })
}
