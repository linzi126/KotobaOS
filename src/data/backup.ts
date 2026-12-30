import { z } from 'zod'
import { db, type KotobaDB } from './db'
import { convertLegacy, type LegacyTables, plainIcon } from './legacy'
import { entrySchema, reviewSchema, sceneSchema, storySchema, type Entry, type ReviewLog, type Scene, type Story } from './schema'

export const backupVersion = 2
const envelope = z.strictObject({
  format: z.literal('kotoba-os'),
  version: z.literal(backupVersion),
  exportedAt: z.iso.datetime(),
  scenes: z.array(sceneSchema),
  entries: z.array(entrySchema),
  reviewLog: z.array(reviewSchema),
  /** 场景文章：较早的备份没有这一项。 */
  stories: z.array(storySchema).default([]),
})
export type Backup = z.infer<typeof envelope>
const legacyEnvelope = z.object({
  format: z.literal('kotoba-os'),
  version: z.literal(1),
  tables: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))),
})

function unique<T extends { id: string }>(rows: T[], name: string) {
  if (new Set(rows.map(row => row.id)).size !== rows.length) throw new Error(name + '中有重复的 ID。')
}

export const syncFormat = 'kotoba-os-sync'
/** GitHub 上的同步文件（kotoba-sync.json）里的备份：备份外面多一层，场景文章单独放。 */
export function syncedBackup(file: { backup?: unknown; stories?: unknown }) {
  const backup = (file.backup ?? {}) as { entries?: { id: string }[]; reviewLog?: { entryId: string }[] }
  // 旧版可能上传过找不到词的复习记录：略过它们，不让整个文件读不出来。
  const known = new Set(Array.isArray(backup.entries) ? backup.entries.map(entry => entry.id) : [])
  const reviewLog = Array.isArray(backup.reviewLog) ? backup.reviewLog.filter(log => known.has(log.entryId)) : backup.reviewLog
  return { ...backup, reviewLog, stories: file.stories ?? [] }
}

/** 选中的文件不是 JSON 时说明原因；在 GitHub 网页上「另存为」得到的是网页。 */
export function readBackupFile(text: string): unknown {
  try { return JSON.parse(text) } catch {
    throw new Error(/^\s*</u.test(text)
      ? '这是一个网页，不是备份文件。在 GitHub 上打开 kotoba-sync.json，点右上角的下载按钮，再选下载好的文件。'
      : '这个文件不完整或不是备份文件，请重新下载后再试。')
  }
}

/** 读取备份：支持新版（v2）、旧版（v1，自动转换）和 GitHub 上的同步文件。返回校验后的数据。 */
export function parseBackup(value: unknown): Backup & { legacy: boolean } {
  if (typeof value === 'object' && value !== null && (value as { format?: unknown }).format === syncFormat) return parseBackup(syncedBackup(value))
  if (typeof value !== 'object' || value === null || (value as { format?: unknown }).format !== 'kotoba-os') {
    throw new Error('这不是ことば帖的备份文件。请选「导出到本地」得到的文件，或 GitHub 上的 kotoba-sync.json。')
  }
  const version = (value as { version?: unknown }).version
  let backup: Backup
  let legacy = false
  if (version === 1) {
    const old = legacyEnvelope.safeParse(value)
    if (!old.success) throw new Error('旧版备份文件格式不完整。')
    const converted = convertLegacy(old.data.tables as LegacyTables)
    backup = { format: 'kotoba-os', version: backupVersion, exportedAt: new Date().toISOString(), scenes: converted.scenes, entries: converted.entries, reviewLog: converted.reviews, stories: [] }
    legacy = true
  } else {
    const parsed = envelope.safeParse(value)
    if (!parsed.success) throw new Error('备份文件无法通过校验：' + (parsed.error.issues[0]?.path.join('.') || '格式错误'))
    backup = parsed.data
  }
  backup.scenes = backup.scenes.map(scene => ({ ...scene, icon: plainIcon(scene.icon) }))
  unique(backup.scenes, '场景')
  unique(backup.entries, '表达')
  unique(backup.reviewLog, '复习记录')
  unique(backup.stories, '场景文章')
  const entryIds = new Set(backup.entries.map(entry => entry.id))
  if (backup.reviewLog.some(log => !entryIds.has(log.entryId))) throw new Error('复习记录引用了备份中不存在的表达。')
  return { ...backup, legacy }
}

export async function exportBackup(database = db): Promise<Backup> {
  return database.transaction('r', [database.scenes, database.entries, database.reviewLog, database.stories], async () => ({
    format: 'kotoba-os' as const,
    version: backupVersion as typeof backupVersion,
    exportedAt: new Date().toISOString(),
    scenes: await database.scenes.toArray(),
    entries: await database.entries.toArray(),
    reviewLog: await database.reviewLog.toArray(),
    stories: await database.stories.toArray(),
  }))
}

type Plan = { add: number; same: number; newer: number; older: number }
export const backupTables = ['scenes', 'entries', 'reviewLog', 'stories'] as const
export type RestorePreview = Record<typeof backupTables[number], Plan>

/** 键排序后的 JSON，用来判断两条记录内容是否相同。 */
export function canonical(row: object) { return JSON.stringify(sorted(row)) }

// 同一类记录的键都一样，排好一次就记住。逐条排序在手机上会让页面停住几秒。
const collator = new Intl.Collator()
const keyOrders = new Map<string, string[]>()
function orderOf(keys: string[]) {
  if (keys.length > 40) return keys.sort(collator.compare)
  const id = keys.join('\n')
  let order = keyOrders.get(id)
  if (!order) {
    order = [...keys].sort(collator.compare)
    if (keyOrders.size < 500) keyOrders.set(id, order)
  }
  return order
}
function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted)
  if (!value || typeof value !== 'object' || typeof (value as { toJSON?: unknown }).toJSON === 'function') return value
  const source = value as Record<string, unknown>
  return Object.fromEntries(orderOf(Object.keys(source)).map(key => [key, sorted(source[key])]))
}

async function compare<T extends { id: string; updatedAt?: string; createdAt: string }>(rows: T[], table: { bulkGet(ids: string[]): Promise<(T | undefined)[]> }) {
  const plan: Plan = { add: 0, same: 0, newer: 0, older: 0 }
  const current = await table.bulkGet(rows.map(row => row.id))
  const decisions = rows.map((row, index) => {
    const existing = current[index]
    if (!existing) { plan.add++; return 'add' as const }
    if (canonical(existing) === canonical(row)) { plan.same++; return 'same' as const }
    const incoming = row.updatedAt ?? row.createdAt
    const local = existing.updatedAt ?? existing.createdAt
    if (incoming > local) { plan.newer++; return { replace: existing } }
    plan.older++
    return 'keep' as const
  })
  return { plan, decisions }
}

export async function previewRestore(backup: Backup, database = db): Promise<RestorePreview> {
  return {
    scenes: (await compare(backup.scenes, database.scenes)).plan,
    entries: (await compare(backup.entries, database.entries)).plan,
    reviewLog: (await compare(backup.reviewLog, database.reviewLog)).plan,
    stories: (await compare(backup.stories, database.stories)).plan,
  }
}

type UndoRecord = { at: string; added: Record<string, string[]>; replaced: { scenes: Scene[]; entries: Entry[]; reviewLog: ReviewLog[]; stories?: Story[] } }

/**
 * 合并备份：本机没有的记录加入；同一条记录取更新时间较新的版本；本机较新的保留不动。
 * 整个过程在一个事务里完成，并记下撤销信息，可以用「撤销上次恢复」还原。
 */
export async function restoreBackup(backup: Backup, database: KotobaDB = db) {
  return database.transaction('rw', [database.scenes, database.entries, database.reviewLog, database.stories, database.settings], async () => {
    const undo: UndoRecord = { at: new Date().toISOString(), added: {}, replaced: { scenes: [], entries: [], reviewLog: [], stories: [] } }
    const result = { added: 0, updated: 0, kept: 0 }
    // 同步记得已经删掉的词，从备份里找回来算是新的改动，否则下次同步又会被删掉。
    const synced = (await database.settings.get('sync-state'))?.value as { deleted?: Record<string, Record<string, string>> } | undefined
    const revive = <T extends { id: string }>(name: string, row: T) => 'updatedAt' in row && synced?.deleted?.[name]?.[row.id] ? { ...row, updatedAt: undo.at } : row
    for (const name of backupTables) {
      const rows = backup[name] as (Scene | Entry | ReviewLog | Story)[]
      const table = database.table(name)
      const { decisions } = await compare(rows, table)
      const writes: object[] = []
      undo.added[name] = []
      rows.forEach((row, index) => {
        const decision = decisions[index]
        if (decision === 'add') { writes.push(revive(name, row)); undo.added[name].push(row.id); result.added++ }
        else if (decision === 'keep') result.kept++
        else if (decision !== 'same') { writes.push(row); ((undo.replaced[name] ??= []) as object[]).push(decision.replace); result.updated++ }
      })
      await table.bulkPut(writes)
    }
    await database.settings.put({ id: 'restore-undo', value: undo })
    return result
  })
}

export async function undoLastRestore(database: KotobaDB = db) {
  return database.transaction('rw', [database.scenes, database.entries, database.reviewLog, database.stories, database.settings], async () => {
    const row = await database.settings.get('restore-undo')
    if (!row) return false
    const undo = row.value as UndoRecord
    for (const name of backupTables) {
      await database.table(name).bulkDelete(undo.added[name] ?? [])
      await database.table(name).bulkPut(undo.replaced[name] ?? [])
    }
    await database.settings.delete('restore-undo')
    return true
  })
}

export function backupFileName(now = new Date()) {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `kotoba-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.json`
}
