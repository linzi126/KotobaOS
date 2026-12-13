import { ref } from 'vue'
import { registerSW } from 'virtual:pwa-register'
import changelog from '../CHANGELOG.md?raw'
import { canReloadSafely, latestReleaseNotes, versionChange, versionStorageKey, type ReleaseNotes } from './data/app-update'

export const appVersion = __APP_VERSION__
export const updateReady = ref(false)
export const updating = ref(false)
export const justUpdated = ref<ReleaseNotes | undefined>()

const checkInterval = 60 * 60 * 1000
let applyUpdate: ((reload?: boolean) => Promise<void>) | undefined

function editableValues() {
  const fields = document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    'textarea:not([readonly]):not([disabled]), input:not([type]):not([readonly]):not([disabled]), input[type="text"]:not([readonly]):not([disabled]), input[type="search"]:not([readonly]):not([disabled])',
  )
  return [...fields].map(field => field.value)
}

export async function installUpdate() {
  if (!applyUpdate || updating.value) return
  updating.value = true
  try { await applyUpdate(true) }
  catch { updating.value = false }
}

function rememberVersion() {
  try {
    const change = versionChange(localStorage.getItem(versionStorageKey), appVersion)
    if (change === 'updated') justUpdated.value = latestReleaseNotes(changelog) ?? { title: '应用已更新', items: [] }
    if (change !== 'same') localStorage.setItem(versionStorageKey, appVersion)
  } catch { /* 无法使用本地存储时不提示版本变化。 */ }
}

export function dismissUpdateNotes() {
  justUpdated.value = undefined
}

export function startUpdates() {
  rememberVersion()
  applyUpdate = registerSW({
    immediate: true,
    onNeedRefresh() {
      updateReady.value = true
      // 用户已切到其他应用且没有未保存的输入时，直接在后台完成更新。
      if (document.visibilityState === 'hidden' && canReloadSafely(editableValues())) void installUpdate()
    },
    onRegisteredSW(_url, registration) {
      if (!registration) return
      const check = () => { if (navigator.onLine !== false) void registration.update().catch(() => undefined) }
      setInterval(check, checkInterval)
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check()
        else if (updateReady.value && canReloadSafely(editableValues())) void installUpdate()
      })
    },
  })
}
