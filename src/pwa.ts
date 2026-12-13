import { ref } from 'vue'
import changelog from '../CHANGELOG.md?raw'
import { canReloadSafely, latestReleaseNotes, versionChange, versionStorageKey, type ReleaseNotes } from './data/app-update'

export const appVersion = __APP_VERSION__
export const justUpdated = ref<ReleaseNotes | undefined>()

// 记录当前版本；与上次打开时不同，则显示本次更新要点。
export function rememberVersion() {
  try {
    const change = versionChange(localStorage.getItem(versionStorageKey), appVersion)
    if (change === 'updated') justUpdated.value = latestReleaseNotes(changelog) ?? { title: '应用已更新', items: [] }
    if (change !== 'same') localStorage.setItem(versionStorageKey, appVersion)
  } catch { /* 无法使用本地存储时不提示版本变化。 */ }
}

export function dismissUpdateNotes() {
  justUpdated.value = undefined
}

// 页面上没有正在填写的内容时，才允许自动刷新。
export function noUnsavedInput() {
  const fields = document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    'textarea:not([readonly]):not([disabled]), input:not([type]):not([readonly]):not([disabled]), input[type="text"]:not([readonly]):not([disabled]), input[type="search"]:not([readonly]):not([disabled])',
  )
  return canReloadSafely([...fields].map(field => field.value))
}

// 已安装的应用可能长时间留在后台：回到前台时和每小时再检查一次新版本。
export function watchForUpdates(registration: ServiceWorkerRegistration, onHidden: () => void) {
  const check = () => { if (navigator.onLine !== false) void registration.update().catch(() => undefined) }
  const timer = setInterval(check, 60 * 60 * 1000)
  const onVisibility = () => {
    if (document.visibilityState === 'visible') check()
    else onHidden()
  }
  document.addEventListener('visibilitychange', onVisibility)
  return () => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', onVisibility)
  }
}
