import { liveQuery, type Subscription } from 'dexie'
import { computed, ref, shallowRef } from 'vue'
import { db } from './data/db'
import { listScenes, sceneStats } from './data/scenes'
import type { Entry, Scene, Story } from './data/schema'

// 全应用共用的实时数据：数据库变化（包括其他标签页）会自动刷新界面。
export const entries = shallowRef<Entry[]>([])
export const scenes = shallowRef<Scene[]>([])
export const stories = shallowRef<Story[]>([])
export const loaded = ref(false)
export const loadError = ref('')
/** 过了几秒词库还没读出来（多半是数据库被其他页面占着）。读到后自动消失。 */
export const loadSlow = ref(false)
export const now = ref(new Date())

let subscriptions: Subscription[] = []

export function startStore() {
  if (subscriptions.length) return
  subscriptions = [
    liveQuery(() => db.entries.toArray()).subscribe({
      next: value => { entries.value = value; loaded.value = true; loadSlow.value = false },
      error: () => { loadError.value = '无法读取本机词库。请确认浏览器允许本网站保存数据。' },
    }),
    liveQuery(() => db.stories.toArray()).subscribe({ next: value => { stories.value = value } }),
    liveQuery(() => listScenes()).subscribe({ next: value => { scenes.value = value } }),
  ]
  setTimeout(() => { loadSlow.value = !loaded.value && !loadError.value }, 3000)
  // 每分钟刷新一次「现在」，让到期数量随时间变化。
  setInterval(() => { now.value = new Date() }, 60_000)
}

export const sceneById = computed(() => new Map(scenes.value.map(scene => [scene.id, scene])))
export const stats = computed(() => sceneStats(entries.value, now.value))
/** 每个场景一个颜色（色相），按黄金角分布，相邻场景颜色区分明显。 */

export function sceneNames(ids: string[]) {
  return ids.map(id => sceneById.value.get(id)).filter((scene): scene is Scene => Boolean(scene))
}
