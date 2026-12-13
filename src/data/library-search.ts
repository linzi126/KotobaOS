import type { Table } from 'dexie'
import { db } from './db'
import { includesText, knowledgeSearchFields, longTextMarker, meaningSearchFields, queryGrams } from './search-keys'

type SearchRow = { id: string; itemId?: string } & Record<string, unknown>
export const directSearchLimit = 3000

async function narrow(table: Table<SearchRow>, grams: string[]) {
  if (!grams.length) return
  const [counts, longRows] = await Promise.all([
    Promise.all(grams.map(async key => ({ key, count: await table.where('searchGrams').equals(key).count() }))),
    table.where('searchGrams').equals(longTextMarker).count(),
  ])
  const rarest = counts.reduce((best, next) => next.count < best.count ? next : best)
  return { collection: table.where('searchGrams').anyOf(rarest.key, longTextMarker).distinct(), count: rarest.count + longRows }
}

export async function libraryTextMatches(text: string, database = db) {
  const grams = queryGrams(text)
  const words = database.table<SearchRow>('knowledge')
  const meanings = database.table<SearchRow>('meanings')
  const [wordIndex, meaningIndex] = await Promise.all([narrow(words, grams), narrow(meanings, grams)])
  const meaningIds = new Set<string>()
  await (meaningIndex?.collection || meanings.toCollection()).each(row => {
    if (row.itemId && includesText(row, meaningSearchFields, text)) meaningIds.add(row.itemId)
  })
  let wordIds: Set<string> | undefined
  if (wordIndex && wordIndex.count <= directSearchLimit) {
    wordIds = new Set()
    for (const row of await wordIndex.collection.toArray()) {
      if (includesText(row, knowledgeSearchFields, text)) wordIds.add(row.id)
    }
  }
  return { wordIds, meaningIds }
}
