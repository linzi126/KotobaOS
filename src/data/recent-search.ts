// 最近搜过和最近看过的，只记在本机。
import { ref } from 'vue'

const key = 'kotoba-recent-search'
type Recent = { queries: string[]; viewed: string[] }
function read(): Recent {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? '{}') as Partial<Recent>
    const list = (items: unknown) => Array.isArray(items) ? items.filter((item): item is string => typeof item === 'string') : []
    return { queries: list(value.queries), viewed: list(value.viewed) }
  } catch { return { queries: [], viewed: [] } }
}
export const recent = ref(read())
function save(value: Recent) {
  recent.value = value
  try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* 存不下时只在本次有效 */ }
}
const push = (list: string[], item: string, max: number) => [item, ...list.filter(other => other !== item)].slice(0, max)
export function rememberQuery(query: string) {
  const text = query.trim()
  if (text && text.length <= 40) save({ ...recent.value, queries: push(recent.value.queries, text, 6) })
}
export const rememberViewed = (id: string) => save({ ...recent.value, viewed: push(recent.value.viewed, id, 12) })
export const clearRecent = () => save({ queries: [], viewed: [] })
