// 自动同步：打开应用时、改动后 15 秒、每 5 分钟、切到后台时各同步一次。只在设置里开启了 GitHub 同步时运行。
import { reactive, watch } from 'vue'
import { loadSyncConfig, syncNow, type SyncResult } from './data/sync'
import { entries, scenes } from './store'

export const syncStatus = reactive({ state: 'off' as 'off' | 'idle' | 'syncing' | 'error', message: '', at: '' })

let running: Promise<void> | undefined
let again = false
let timer: number | undefined
let started = false

export async function waitForSync() {
  clearTimeout(timer)
  await running
}

function describe(result: SyncResult) {
  const pulled = [result.added && `新增 ${result.added}`, result.updated && `更新 ${result.updated}`, result.removed && `删除 ${result.removed}`].filter(Boolean)
  return (pulled.length ? '从 GitHub 合并：' + pulled.join('，') + '。' : '') + (result.pushed ? '已保存到 GitHub。' : '已是最新。')
}

export function runSync(): Promise<void> {
  const config = loadSyncConfig()
  if (!config) { syncStatus.state = 'off'; return Promise.resolve() }
  if (running) { again = true; return running }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    syncStatus.state = 'error'
    syncStatus.message = '现在没有网络，联网后会自动同步。'
    return Promise.resolve()
  }
  clearTimeout(timer)
  syncStatus.state = 'syncing'
  running = syncNow(config).then(result => {
    syncStatus.state = 'idle'
    syncStatus.at = new Date().toISOString()
    syncStatus.message = describe(result)
  }).catch((error: unknown) => {
    syncStatus.state = 'error'
    syncStatus.message = error instanceof Error ? error.message : '同步失败，稍后会自动重试。'
  }).finally(() => {
    running = undefined
    if (again) { again = false; schedule(2000) }
  })
  return running
}

function schedule(delay = 15_000) {
  clearTimeout(timer)
  timer = window.setTimeout(() => void runSync(), delay)
}

/** 启动自动同步（重复调用无效）。没有开启同步时什么也不做。 */
export function startAutoSync() {
  const config = loadSyncConfig()
  syncStatus.state = config ? 'idle' : 'off'
  if (!config?.auto || started) return
  started = true
  void runSync()
  let first = true
  watch([entries, scenes], () => {
    if (first) { first = false; return }
    // 同步自己写入的改动不再触发同步。
    if (!running && loadSyncConfig()?.auto) schedule()
  })
  window.setInterval(() => { if (document.visibilityState === 'visible' && loadSyncConfig()?.auto) void runSync() }, 5 * 60_000)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && timer !== undefined && loadSyncConfig()?.auto) void runSync()
  })
}
