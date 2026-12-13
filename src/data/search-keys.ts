import type { KnowledgeItem } from './model'

export function normalized(value: string) {
  return value.normalize('NFKC').trim().toLowerCase().replace(/[ァ-ヶ]/g, letter => String.fromCharCode(letter.charCodeAt(0) - 96))
}

export const knowledgeSearchFields = [
  'expression', 'kana', 'zh', 'ja', 'en', 'original', 'context', 'notes',
  'collocations', 'synonyms', 'antonyms', 'restrictions', 'source',
] as const
export const relatedSearchFields = {
  meanings: ['zh', 'ja', 'qualifier', 'en'],
  examples: ['ja', 'zh', 'source'],
  encounters: ['context', 'source'],
} as const
export const indexedSearchFields = { knowledge: knowledgeSearchFields, ...relatedSearchFields }
export const longTextMarker = '\u0000'
const textLimit = 1024

type SearchableRow = Record<string, unknown> | KnowledgeItem

function searchableValues(row: SearchableRow, fields: readonly string[]) {
  return fields.flatMap(field => {
    const value = (row as Record<string, unknown>)[field]
    if (typeof value === 'string') return [value]
    return Array.isArray(value) ? value.filter((part): part is string => typeof part === 'string') : []
  })
}

function trigrams(chars: string[]) {
  const tokens: string[] = []
  for (let index = 2; index < chars.length; index++) tokens.push(chars[index - 2] + chars[index - 1] + chars[index])
  return tokens
}

export function searchGrams(row: SearchableRow, fields: readonly string[]) {
  const keys = new Set<string>()
  for (const text of searchableValues(row, fields)) {
    const chars = Array.from(normalized(text))
    if (chars.length > textLimit) keys.add(longTextMarker)
    for (const key of trigrams(chars.slice(0, textLimit))) keys.add(key)
  }
  return [...keys]
}

export function queryGrams(text: string) {
  const keys = [...new Set(trigrams(Array.from(text)))]
  // Sample across the full query. Each key remains a necessary condition for a match.
  if (keys.length <= 8) return keys
  return Array.from({ length: 8 }, (_, index) => keys[Math.floor(index * (keys.length - 1) / 7)])
}

export function includesText(row: SearchableRow, fields: readonly string[], query: string) {
  return searchableValues(row, fields).some(text => normalized(text).includes(query))
}
