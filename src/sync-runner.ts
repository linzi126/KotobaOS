// GitHub 同步的时机：全部自动，在后台线程进行，不弹提示。打开应用、回到应用、联网时同步一次；
// 收录、复习等改动停下来一会儿后同步，切出应用时马上同步。只有令牌失效才需要用户处理。
import { reactive, shallowRef, watch } from 'vue'
import { lastSyncAt, loadSyncConfig, saveSyncConfig, SyncError, type SyncConfig, type SyncResult } from './data/sync'
import { mergeClones } from './data/entries'
import { syncInBackground } from './data/sync-background'
import { entries, scenes, stories } from './store'

export const syncConfig = shallowRef<SyncConfig | undefined>(loadSyncConfig())
export const syncStatus = reactive({ state: 'idle' as 'idle' | 'syncing' | 'error', message: '', at: '', expired: false })

const counts = (item: { added: number; updated: number; removed: number }) =>
  [item.added && `新增 ${item.added}`, item.updated && `更新 ${item.updated}`, item.removed && `删除 ${item.removed}`].filter(Boolean).join('，')
function describe(result: SyncResult) {
  const pulled = counts(result)
  return (pulled ? '从 GitHub 合并：' + pulled + '。' : '') + (result.pushed ? '已保存到 GitHub。' : pulled ? '' : '已是最新。')
}

/** 改动停下来多久后同步：连着收录几个词只上传一次。 */
const quiet = 15_000
let timer: number | undefined
let pending = false
let lastRun = 0
let merged = false
// 依次执行，不同时读写。
let queue: Promise<unknown> = Promise.resolve()
let current: AbortController | undefined

async function sync(config: SyncConfig, cancel: AbortSignal) {
  // 从这里开始的同步会带上之前的所有改动。
  clearTimeout(timer)
  pending = false
  lastRun = Date.now()
  syncStatus.state = 'syncing'
  const result = await syncInBackground(config, cancel)
  Object.assign(syncStatus, { state: 'idle', expired: false, at: new Date().toISOString(), message: describe(result) })
  // 已经拿到各台设备的最新数据，这时合并旧版误存的重复词条才安全；有改动会自动再同步。
  if (!merged) { merged = true; await mergeClones().catch(() => undefined) }
}
function enqueue(work: (cancel: AbortSignal) => Promise<void>): Promise<void> {
  const next = queue.then(async () => {
    const controller = current = new AbortController()
    try { await work(controller.signal) } finally { if (current === controller) current = undefined }
  })
  queue = next.catch(() => undefined)
  return next
}

function run() {
  return enqueue(async cancel => {
    if (!syncConfig.value) { syncStatus.state = 'idle'; return }
    try { await sync(syncConfig.value, cancel) } catch (error) {
      pending = true
      syncStatus.state = 'error'
      syncStatus.message = error instanceof Error ? error.message : '同步失败，请稍后再试。'
      syncStatus.expired = error instanceof SyncError && error.status === 401
    }
  })
}
/** 用户点「立即同步」：不等卡住的后台同步，直接让它停下。 */
export function runSync(): Promise<void> {
  if (!syncConfig.value) return Promise.resolve()
  current?.abort()
  syncStatus.state = 'syncing'
  return run()
}
function runQuietly() {
  if (syncConfig.value && !syncStatus.expired && syncStatus.state !== 'syncing' && navigator.onLine !== false) void run()
}

/** 先真正同步成功一次，再记住令牌：填错的令牌不会留在本机。 */
export function connectSync(config: SyncConfig): Promise<void> {
  current?.abort()
  return enqueue(async cancel => {
    try {
      await sync(config, cancel)
      syncConfig.value = saveSyncConfig(config)
    } catch (error) {
      syncStatus.state = 'idle'
      syncStatus.message = ''
      throw error
    }
  })
}
export function disconnectSync(): Promise<void> {
  current?.abort()
  return enqueue(async () => {
    clearTimeout(timer)
    pending = false
    syncConfig.value = undefined
    Object.assign(syncStatus, { state: 'idle', message: '', at: '', expired: false })
  })
}

let started = false
/** 开始自动同步（重复调用无效）。没有连接 GitHub 时什么也不做。 */
export function startAutoSync() {
  if (started) return
  started = true
  if (syncConfig.value) void lastSyncAt().then(at => { syncStatus.at ||= at ?? '' })
  runQuietly()
  watch([entries, scenes, stories], () => {
    if (!syncConfig.value) return
    pending = true
    clearTimeout(timer)
    // 正在同步时先等它结束，再把新改动传上去。
    const later = () => { if (syncStatus.state === 'syncing') timer = window.setTimeout(later, quiet); else runQuietly() }
    timer = window.setTimeout(later, quiet)
  })
  const back = () => { if (document.visibilityState === 'visible' && (pending || Date.now() - lastRun > 30_000)) runQuietly() }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') back()
    else if (pending) runQuietly()
  })
  window.addEventListener('online', back)
  window.setInterval(() => { if (Date.now() - lastRun > 5 * 60_000) back() }, 60_000)
}
