// 自动整理的输入和预览卡片。放在页面之外：整理到一半离开收录页或刷新，也不会丢、不会重复。
import { ref, shallowRef, watch } from 'vue'
import { parseBatch, sameText, type CollectionResult } from './data/entries'
import { prepareMany, type Draft, type PrepareOptions } from './data/prepare'
import { holdReload } from './pwa'

const inputKey = 'kotoba-quick-input'
const draftsKey = 'kotoba-quick-drafts'
function read<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback } catch { return fallback }
}
function write(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* 存储不可用时只在本次打开期间有效 */ }
}

/** 同一个词只留第一张。旧版可能存下了重复的卡片，打开时一起清掉。 */
export function uniqueDrafts(list: Draft[]) {
  return list.filter((draft, index) => list.findIndex(other => sameText(other.value.text, draft.value.text)) === index)
}

export const raw = ref<string>(read(inputKey, ''))
export const drafts = ref<Draft[]>(uniqueDrafts(read<Draft[]>(draftsKey, [])))
export const preparing = ref(false)
export const progress = ref({ done: 0, total: 0 })
export const busy = ref(false)
export const receipt = shallowRef<CollectionResult[]>([])
export const notice = ref('')
export const message = ref('')
watch(raw, value => write(inputKey, value), { flush: 'sync' })
watch(drafts, value => write(draftsKey, value), { deep: true, immediate: true, flush: 'sync' })
// 整理途中不自动刷新页面。
watch([preparing, busy], ([working, saving]) => { holdReload.value = working || saving })

export const waiting = (text: string) => drafts.value.some(draft => sameText(draft.value.text, text))
/** 加一张预览卡；已经有同一个词时不加，返回 false。 */
export function addDraft(draft: Draft, at = drafts.value.length) {
  if (waiting(draft.value.text)) return false
  drafts.value = [...drafts.value.slice(0, at), draft, ...drafts.value.slice(at)]
  return true
}
export function removeDraft(key: string) { drafts.value = drafts.value.filter(draft => draft.key !== key) }

/** 整理输入框里的内容，返回已经在预览里、没有重复添加的词。失败时没整理完的行留在输入框。 */
export async function organize(options: PrepareOptions): Promise<string[]> {
  if (preparing.value) return []
  const lines = parseBatch(raw.value)
  const skipped = lines.filter(line => waiting(line.text)).map(line => line.text)
  const todo = lines.filter(line => !waiting(line.text))
  const left = new Set(todo)
  const remaining = () => [...left].map(line => line.text + (line.meaning ? '｜' + line.meaning : '')).join('\n')
  const order = new Map<string, number>()
  preparing.value = true
  progress.value = { done: 0, total: todo.length }
  write(inputKey, remaining())
  try {
    await prepareMany(todo, options, (draft, index) => {
      order.set(draft.key, index)
      const next = drafts.value.findIndex(item => (order.get(item.key) ?? -1) > index)
      addDraft(draft, next < 0 ? undefined : next)
      // 整理好一条就从保存的输入里去掉一条，中途刷新不会再整理一遍。
      left.delete(todo[index]!)
      write(inputKey, remaining())
      progress.value.done++
    })
  } finally {
    raw.value = remaining()
    preparing.value = false
  }
  return skipped
}
