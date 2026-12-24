import { ref } from 'vue'
import { registerSW } from 'virtual:pwa-register'
import changelog from '../CHANGELOG.md?raw'
import {
  autoUpdateStorageKey, canReloadSafely, lastCheckedStorageKey, latestReleaseNotes, parseAutoUpdate,
  versionChange, versionStorageKey, type ReleaseNotes,
} from './data/app-update'

export const appVersion = __APP_VERSION__
export const buildTime = __BUILD_TIME__
export const currentNotes = latestReleaseNotes(changelog)
export const justUpdated = ref<ReleaseNotes | undefined>()

function readStorage(key: string) {
  try { return localStorage.getItem(key) } catch { return null }
}
function writeStorage(key: string, value: string) {
  try { localStorage.setItem(key, value) } catch { /* 无法使用本地存储时只在本次会话生效。 */ }
}

// 记录当前版本；与上次打开时不同，则显示本次更新要点。
export function rememberVersion() {
  try {
    const change = versionChange(localStorage.getItem(versionStorageKey), appVersion)
    if (change === 'updated') justUpdated.value = currentNotes ?? { title: '应用已更新', items: [] }
    if (change !== 'same') localStorage.setItem(versionStorageKey, appVersion)
  } catch { /* 无法使用本地存储时不提示版本变化。 */ }
}

export function dismissUpdateNotes() {
  justUpdated.value = undefined
}

/** 正在处理内容（例如自动整理）时设为 true，暂不自动刷新。 */
export const holdReload = ref(false)

// 页面上没有正在填写的内容时，才允许自动刷新。
export function noUnsavedInput() {
  if (holdReload.value) return false
  const fields = document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    'textarea:not([readonly]):not([disabled]), input:not([type]):not([readonly]):not([disabled]), input[type="text"]:not([readonly]):not([disabled]), input[type="search"]:not([readonly]):not([disabled])',
  )
  return canReloadSafely([...fields].map(field => field.value))
}

// —— 全应用共用的更新状态：顶部提示和“版本更新”页面都读这里。 ——
export const updateAvailable = ref(false)
export const updateBannerHidden = ref(false)
export const updateApplying = ref(false)
export const updateChecking = ref(false)
export const updateMessage = ref('')
export const lastChecked = ref(readStorage(lastCheckedStorageKey) ?? '')
export const autoUpdate = ref(parseAutoUpdate(readStorage(autoUpdateStorageKey)))
export const updateSupported = ref(false)

let started = false
let activated = false
let registration: ServiceWorkerRegistration | undefined
let update: ((reload?: boolean) => Promise<void>) | undefined
let applyTimer: ReturnType<typeof setTimeout> | undefined

export function setAutoUpdate(value: boolean) {
  autoUpdate.value = value
  writeStorage(autoUpdateStorageKey, value ? 'on' : 'off')
  if (value) updateInBackground()
}

function markChecked() {
  lastChecked.value = new Date().toISOString()
  writeStorage(lastCheckedStorageKey, lastChecked.value)
}

function markAvailable() {
  updateAvailable.value = true
  updateBannerHidden.value = false
}

// 离开应用、自动更新开着且没有未保存输入时，直接在后台完成更新。
function updateInBackground() {
  if (autoUpdate.value && updateAvailable.value && document.visibilityState === 'hidden' && noUnsavedInput()) void applyUpdate()
}

async function checkQuietly() {
  if (!registration || navigator.onLine === false) return
  try {
    await registration.update()
    markChecked()
  } catch { /* 后台检查失败时下次再试。 */ }
}

// 注册 Service Worker，并在回到前台时、以及每小时检查一次新版本。只执行一次。
export function startUpdates() {
  if (started || !('serviceWorker' in navigator)) return
  started = true
  // 告诉新下载的 Service Worker：本页面会显示更新提示，请等待用户确认（见 public/sw-legacy.js）。
  navigator.serviceWorker.addEventListener('message', event => {
    if (event.data?.type === 'kotoba-update-aware?') event.ports[0]?.postMessage(true)
    // 看不见时不占词库，不用把这个页面换掉（见 public/sw-release.js）。
    if (event.data?.type === 'kotoba-resting?') event.ports[0]?.postMessage(true)
  })
  navigator.serviceWorker.startMessages()
  // 第一次打开时还没有旧版在管理页面，下面的 onNeedReload 不会触发；用户点了更新，新版接管后就刷新。
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (updateApplying.value) window.location.reload()
  })
  update = registerSW({
    onNeedRefresh() {
      markAvailable()
      updateInBackground()
    },
    onRegisteredSW(_url, value) {
      if (!value) return
      registration = value
      updateSupported.value = true
      setInterval(checkQuietly, 60 * 60 * 1000)
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void checkQuietly()
        else updateInBackground()
      })
    },
    onNeedReload() {
      activated = true
      if (updateApplying.value) window.location.reload()
      else markAvailable()
    },
  })
}

function waitForInstall(worker: ServiceWorker, timeout = 30_000) {
  return new Promise<void>(resolve => {
    const done = () => { clearTimeout(timer); worker.removeEventListener('statechange', onChange); resolve() }
    const onChange = () => { if (worker.state === 'installed' || worker.state === 'redundant' || worker.state === 'activated') done() }
    const timer = setTimeout(done, timeout)
    worker.addEventListener('statechange', onChange)
    onChange()
  })
}

export type CheckResult = 'available' | 'latest' | 'offline' | 'unsupported' | 'failed'

// 用户点“检查更新”：立刻向服务器要最新版本，等新版下载完成再给出结果。
export async function checkForUpdates(): Promise<CheckResult> {
  if (updateAvailable.value) return 'available'
  if (!registration) return 'unsupported'
  if (!navigator.onLine) return 'offline'
  updateChecking.value = true
  try {
    await registration.update()
    markChecked()
    const incoming = registration.installing ?? registration.waiting
    if (incoming) await waitForInstall(incoming)
    // onNeedRefresh 在 worker 安装完成后的同一轮事件里触发，稍等一下再读状态。
    await new Promise(resolve => setTimeout(resolve, 300))
    if (registration.waiting) markAvailable()
    return updateAvailable.value ? 'available' : 'latest'
  } catch {
    return navigator.onLine ? 'failed' : 'offline'
  } finally {
    updateChecking.value = false
  }
}

export async function applyUpdate() {
  if (updateApplying.value || !update) return
  if (activated) {
    window.location.reload()
    return
  }
  updateApplying.value = true
  updateMessage.value = ''
  try {
    await update()
    clearTimeout(applyTimer)
    applyTimer = setTimeout(() => {
      updateApplying.value = false
      updateMessage.value = '更新还在等待，可以重试或稍后继续。'
    }, 12_000)
  } catch {
    updateApplying.value = false
    updateMessage.value = '现在无法应用更新，请稍后重试。'
  }
}

// 新版接管后，旧页面再加载页面文件可能失败：没有未保存输入时刷新一次，进入新版。
const chunkReloadKey = 'kotoba-chunk-reload'
export function reloadForMissingChunk(target?: string) {
  try {
    if (sessionStorage.getItem(chunkReloadKey)) return false
    if (!noUnsavedInput()) return false
    sessionStorage.setItem(chunkReloadKey, '1')
  } catch { return false }
  if (target) window.location.hash = target
  window.location.reload()
  return true
}
export function clearChunkReloadFlag() {
  try { sessionStorage.removeItem(chunkReloadKey) } catch { /* 无需处理。 */ }
}
