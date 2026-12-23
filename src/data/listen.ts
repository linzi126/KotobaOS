// 连续朗读：要朗读的列表、选项和听到哪里，都只记在本机。
import { reactive, watch } from 'vue'

export type ListenOptions = { hideMeaning: boolean; recall: boolean; gap: number; readMeaning: boolean; shuffle: boolean }
export const gaps = [2, 3, 5, 8]
// hideMeaning 是词库列表的；其余是连续朗读的。
const defaults: ListenOptions = { hideMeaning: false, recall: true, gap: 3, readMeaning: false, shuffle: false }

function read<T extends object>(storage: () => Storage, key: string): Partial<T> {
  try {
    const value: unknown = JSON.parse(storage().getItem(key) ?? '{}')
    return value && typeof value === 'object' ? value as Partial<T> : {}
  } catch { return {} }
}
function write(storage: () => Storage, key: string, value: unknown) {
  try { storage().setItem(key, JSON.stringify(value)) } catch { /* 存不下时只在本次有效 */ }
}
const local = () => localStorage
const session = () => sessionStorage

export function parseListenOptions(value: Partial<ListenOptions>): ListenOptions {
  const flag = (name: 'hideMeaning' | 'recall' | 'readMeaning' | 'shuffle') => typeof value[name] === 'boolean' ? value[name] : defaults[name]
  return { hideMeaning: flag('hideMeaning'), recall: flag('recall'), readMeaning: flag('readMeaning'), shuffle: flag('shuffle'), gap: gaps.includes(value.gap!) ? value.gap! : defaults.gap }
}
export const listenOptions = reactive(parseListenOptions(read<ListenOptions>(local, 'kotoba-listen-options')))
watch(listenOptions, value => write(local, 'kotoba-listen-options', value))

export type ListenList = { ids: string[]; key: string }
let list: ListenList | undefined
export function setListenList(ids: string[], key: string) {
  list = { ids, key }
  write(session, 'kotoba-listen-list', list)
}
/** 刷新页面后仍是同一个列表。 */
export function getListenList(): ListenList {
  const saved = list ?? read<ListenList>(session, 'kotoba-listen-list')
  return { ids: Array.isArray(saved.ids) ? saved.ids : [], key: typeof saved.key === 'string' ? saved.key : '' }
}

/** 同一种筛选和排序，下次从上次的那一条接着听。 */
export function savePlace(key: string, id?: string) { write(local, 'kotoba-listen-place', id ? { key, id } : {}) }
export function findPlace(key: string, ids: string[]) {
  const place = read<{ key: string; id: string }>(local, 'kotoba-listen-place')
  return place.key === key && place.id ? Math.max(0, ids.indexOf(place.id)) : 0
}

/** 打乱还没听的，现在这一条放在最前。 */
export function shuffled(ids: string[], first?: string) {
  const rest = ids.filter(id => id !== first)
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[rest[i], rest[j]] = [rest[j]!, rest[i]!]
  }
  return first ? [first, ...rest] : rest
}
