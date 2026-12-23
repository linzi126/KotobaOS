// GitHub 同步的时机：打开应用、回到应用、联网时检查 GitHub 有没有更新；本机数据变化后检查有没有没上传的。
// 有变化先提示，用户点了才同步；在设置里选了「不再提示」就直接同步。
import { computed, reactive, ref, shallowRef, watch } from 'vue'
import { checkRemote, lastSyncAt, loadSyncConfig, localChanges, saveSyncConfig, syncNow, SyncError, type LocalChanges, type RemoteChanges, type SyncConfig, type SyncResult } from './data/sync'
import { entries, scenes, stories } from './store'

export const syncConfig = shallowRef<SyncConfig | undefined>(loadSyncConfig())
export const syncStatus = reactive({ state: 'idle' as 'idle' | 'syncing' | 'error', message: '', at: '', expired: false })
const remote = shallowRef<RemoteChanges>()
const local = shallowRef<LocalChanges>()
const dismissed = reactive({ remote: '', local: '', expired: false })

const counts = (item: { added: number; updated: number; removed: number }) =>
  [item.added && `新增 ${item.added}`, item.updated && `更新 ${item.updated}`, item.removed && `删除 ${item.removed}`].filter(Boolean).join('，')

export const syncPrompt = computed(() => {
  if (!syncConfig.value) return undefined
  if (syncStatus.expired) return dismissed.expired ? undefined : { title: 'GitHub 令牌已失效', text: '换一个新令牌就能继续同步，本机数据不受影响。', action: '', expired: true }
  if (syncConfig.value.silent) return undefined
  const down = remote.value && remote.value.sha !== dismissed.remote ? remote.value : undefined
  const up = local.value && local.value.key !== dismissed.local ? local.value : undefined
  const mine = local.value ? (local.value.entries ? `这台手机有 ${local.value.entries} 条改动还没上传` : '这台手机有改动还没上传') : ''
  if (down) return { title: 'GitHub 上有新数据', text: counts(down) + '。' + (mine ? mine + '，会一起合并。' : '更新到这台手机？'), action: '更新', expired: false }
  if (up) return { title: '要上传到 GitHub 吗？', text: mine + '。', action: '上传', expired: false }
  return undefined
})
export function dismissPrompt() {
  dismissed.remote = remote.value?.sha ?? ''
  dismissed.local = local.value?.key ?? ''
  dismissed.expired = syncStatus.expired
}

function describe(result: SyncResult) {
  const pulled = counts(result)
  return (pulled ? '从 GitHub 合并：' + pulled + '。' : '') + (result.pushed ? '已保存到 GitHub。' : pulled ? '' : '已是最新。')
}
function fail(error: unknown) {
  syncStatus.state = 'error'
  syncStatus.message = error instanceof Error ? error.message : '同步失败，请稍后再试。'
  syncStatus.expired = error instanceof SyncError && error.status === 401
}

// 检查和同步依次执行，不同时读写。
let queue: Promise<unknown> = Promise.resolve()
function enqueue<T>(work: () => Promise<T>): Promise<T> {
  const next = queue.then(work, work)
  queue = next.catch(() => undefined)
  return next
}

// 用户点了同步就不再等后台检查，直接让它停下。
let background: AbortController | undefined
function cancellableFetch(cancel: AbortSignal): typeof fetch {
  return (input, init) => {
    const controller = new AbortController()
    for (const signal of [cancel, init?.signal]) {
      if (signal?.aborted) controller.abort()
      else signal?.addEventListener('abort', () => controller.abort(), { once: true })
    }
    return fetch(input, { ...init, signal: controller.signal })
  }
}

async function sync(config: SyncConfig) {
  syncStatus.state = 'syncing'
  const result = await syncNow(config)
  syncStatus.state = 'idle'
  syncStatus.expired = false
  syncStatus.at = new Date().toISOString()
  syncStatus.message = describe(result)
  remote.value = undefined
  local.value = await localChanges(config)
}

export function runSync(): Promise<void> {
  if (!syncConfig.value) return Promise.resolve()
  background?.abort()
  syncStatus.state = 'syncing'
  return enqueue(async () => {
    if (!syncConfig.value) { syncStatus.state = 'idle'; return }
    try { await sync(syncConfig.value) } catch (error) { fail(error) }
  })
}

/** 先真正同步成功一次，再记住令牌：填错的令牌不会留在本机。 */
export function connectSync(config: SyncConfig): Promise<void> {
  background?.abort()
  return enqueue(async () => {
    try {
      const next = { ...config, silent: syncConfig.value?.silent }
      await sync(next)
      syncConfig.value = saveSyncConfig(next)
    } catch (error) {
      syncStatus.state = 'idle'
      syncStatus.message = ''
      throw error
    }
  })
}
export function disconnectSync(): Promise<void> {
  background?.abort()
  return enqueue(async () => {
    syncConfig.value = undefined
    remote.value = undefined
    local.value = undefined
    Object.assign(syncStatus, { state: 'idle', message: '', at: '', expired: false })
  })
}
export function setSilentSync(silent: boolean) {
  if (!syncConfig.value) return
  syncConfig.value = saveSyncConfig({ ...syncConfig.value, silent })
  if (silent) void runSync()
}

const lastCheck = ref(0)
function check(withRemote: boolean): Promise<void> {
  return enqueue(async () => {
    const config = syncConfig.value
    if (!config) return
    local.value = await localChanges(config)
    if (withRemote && navigator.onLine !== false) {
      lastCheck.value = Date.now()
      background = new AbortController()
      try {
        remote.value = await checkRemote(config, undefined, cancellableFetch(background.signal))
        if (syncStatus.expired) Object.assign(syncStatus, { state: 'idle', message: '', expired: false })
      } catch (error) {
        // 临时的网络问题下次再查，不打扰；令牌失效要告诉用户。
        if (error instanceof SyncError && error.status === 401) fail(error)
        return
      } finally { background = undefined }
    }
    if (config.silent && navigator.onLine !== false && (remote.value || local.value)) {
      try { await sync(config) } catch (error) { fail(error) }
    }
  })
}

let started = false
/** 启动检查（重复调用无效）。没有连接 GitHub 时什么也不做。 */
export function startAutoSync() {
  if (started) return
  started = true
  if (syncConfig.value) void lastSyncAt().then(at => { syncStatus.at ||= at ?? '' })
  void check(true)
  let timer: number | undefined
  watch([entries, scenes, stories], () => {
    if (!syncConfig.value) return
    clearTimeout(timer)
    timer = window.setTimeout(() => void check(false), 2500)
  })
  const recheck = () => { if (document.visibilityState === 'visible' && Date.now() - lastCheck.value > 30_000) void check(true) }
  document.addEventListener('visibilitychange', recheck)
  window.addEventListener('online', recheck)
  window.setInterval(() => { if (Date.now() - lastCheck.value > 5 * 60_000) recheck() }, 60_000)
}
