import { db } from './db'
import { defaultScenes, plainIcon, sceneIcon, sceneIdFor } from './legacy'
import { sceneSchema, type Entry, type Scene } from './schema'
import { isDue, mastery, type Mastery } from './srs'

/** 第一次打开时放入默认场景。只执行一次，之后用户删除的场景不会再出现。 */
export async function ensureDefaultScenes(database = db, now = new Date()) {
  // 每次启动都会调用：先只读检查，不和其他页面抢写入。
  if (await database.settings.get('scenes-seeded')) return
  await database.transaction('rw', [database.scenes, database.settings], async () => {
    if (await database.settings.get('scenes-seeded')) return
    const existing = await database.scenes.toArray()
    const names = new Set(existing.map(scene => scene.name))
    const ids = new Set(existing.map(scene => scene.id))
    const timestamp = now.toISOString()
    const additions = defaultScenes
      .filter(scene => !ids.has(sceneIdFor(scene.tag)) && !names.has(scene.name))
      .map((scene, index) => sceneSchema.parse({
        id: sceneIdFor(scene.tag), name: scene.name, icon: sceneIcon(scene.tag), group: scene.group,
        order: existing.length + index, note: '', createdAt: timestamp, updatedAt: timestamp,
      }))
    await database.scenes.bulkAdd(additions)
    await database.settings.put({ id: 'scenes-seeded', value: timestamp })
  })
}

/** 场景标记是一个字；没填过的取名称首字，用户自己填的原样显示。 */
export function sceneMark(icon: string, name: string) {
  return plainIcon(icon) || ([...name][0] ?? '・')
}

/**
 * 把旧版存下的表情图标换成一个字。不改修改时间：读 GitHub 和备份时也这样换，
 * 每台设备得到的一样，不会互相覆盖。
 */
export async function dropEmojiIcons(database = db) {
  // 每次启动都会调用：先只读检查，不和其他页面抢写入。
  if (!(await database.scenes.toArray()).some(scene => plainIcon(scene.icon) !== scene.icon)) return 0
  return database.transaction('rw', database.scenes, async () => {
    const old = (await database.scenes.toArray()).filter(scene => plainIcon(scene.icon) !== scene.icon)
    await database.scenes.bulkPut(old.map(scene => ({ ...scene, icon: plainIcon(scene.icon) })))
    return old.length
  })
}

export async function listScenes(database = db) {
  return (await database.scenes.toArray()).sort((a, b) => a.order - b.order || a.name.localeCompare(b.name))
}

export async function saveScene(input: Pick<Scene, 'name' | 'icon' | 'group'> & { id?: string; note?: string }, database = db) {
  return database.transaction('rw', database.scenes, async () => {
    const now = new Date().toISOString()
    const scenes = await database.scenes.toArray()
    const name = input.name.trim()
    if (scenes.some(scene => scene.id !== input.id && scene.name === name)) throw new Error('已经有同名场景。')
    const current = input.id ? scenes.find(scene => scene.id === input.id) : undefined
    const scene = sceneSchema.parse({
      id: current?.id ?? 'scene-' + crypto.randomUUID(), name, icon: plainIcon(input.icon.trim()), group: input.group.trim() || '我的场景',
      order: current?.order ?? Math.max(-1, ...scenes.map(row => row.order)) + 1, note: input.note ?? current?.note ?? '',
      createdAt: current?.createdAt ?? now, updatedAt: now,
    })
    await database.scenes.put(scene)
    return scene
  })
}

/** 删除场景只解除词条与场景的关联，词条和学习记录都保留；这个场景的文章一起删除。 */
export async function deleteScene(id: string, database = db) {
  await database.transaction('rw', [database.scenes, database.entries, database.stories], async () => {
    const now = new Date().toISOString()
    await database.stories.where('sceneId').equals(id).delete()
    await database.entries.where('sceneIds').equals(id).modify(entry => {
      entry.sceneIds = entry.sceneIds.filter(sceneId => sceneId !== id)
      entry.updatedAt = now
    })
    await database.scenes.delete(id)
  })
}

export type SceneStats = { total: number; due: number; counts: Record<Mastery, number> }

export function emptyStats(): SceneStats {
  return { total: 0, due: 0, counts: { new: 0, learning: 0, familiar: 0, mastered: 0 } }
}

/** 按场景汇总掌握情况。键 '' 表示没有场景的词条。 */
export function sceneStats(entries: Entry[], now = new Date()) {
  const stats = new Map<string, SceneStats>()
  for (const entry of entries) {
    const level = mastery(entry.card)
    const due = isDue(entry, now)
    for (const id of entry.sceneIds.length ? entry.sceneIds : ['']) {
      const row = stats.get(id) ?? emptyStats()
      row.total++
      row.counts[level]++
      if (due) row.due++
      stats.set(id, row)
    }
  }
  return stats
}

export function groupScenes(scenes: Scene[]) {
  const groups = new Map<string, Scene[]>()
  for (const scene of scenes) groups.set(scene.group, [...(groups.get(scene.group) ?? []), scene])
  return [...groups.entries()].map(([name, items]) => ({ name, scenes: items }))
}
