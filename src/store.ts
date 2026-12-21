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
export const now = ref(new Date())

let subscriptions: Subscription[] = []

export function startStore() {
  if (subscriptions.length) return
  subscriptions = [
    liveQuery(() => db.entries.toArray()).subscribe({
      next: value => { entries.value = value; loaded.value = true },
      error: () => { loadError.value = '无法读取本机词库。请确认浏览器允许本网站保存数据。' },
    }),
    liveQuery(() => db.stories.toArray()).subscribe({ next: value => { stories.value = value } }),
    liveQuery(() => listScenes()).subscribe({ next: value => { scenes.value = value } }),
  ]
  // 每分钟刷新一次「现在」，让到期数量随时间变化。
  setInterval(() => { now.value = new Date() }, 60_000)
}

export const sceneById = computed(() => new Map(scenes.value.map(scene => [scene.id, scene])))
export const stats = computed(() => sceneStats(entries.value, now.value))
/** 每个场景一个颜色（色相），按黄金角分布，相邻场景颜色区分明显。 */
export const sceneHues = computed(() => new Map(scenes.value.map((scene, index) => [scene.id, Math.round((index * 137.508 + 150) % 360)])))
export function sceneHue(id: string) { return sceneHues.value.get(id) ?? 270 }

export function sceneNames(ids: string[]) {
  return ids.map(id => sceneById.value.get(id)).filter((scene): scene is Scene => Boolean(scene))
}
