import { reactive } from 'vue'
import { z } from 'zod'
import { db } from './db'

export const speechModes = { auto: '自动（优先系统语音）', system: '系统日语语音', google: 'Google 在线朗读', off: '关闭朗读' } as const

const preferencesSchema = z.object({
  dailyNew: z.number().int().min(0).max(200).catch(10),
  speech: z.enum(['auto', 'system', 'google', 'off']).catch('auto'),
  speechRate: z.number().min(0.5).max(1.5).catch(0.9),
  showReading: z.boolean().catch(true),
  lastSceneIds: z.array(z.string()).catch([]),
  backupAt: z.string().catch(''),
})
export type Preferences = z.infer<typeof preferencesSchema>

export const preferences = reactive<Preferences>(preferencesSchema.parse({}))

export async function loadPreferences(database = db) {
  const row = await database.settings.get('preferences')
  Object.assign(preferences, preferencesSchema.parse(row?.value ?? {}))
  return preferences
}

export async function savePreferences(changes: Partial<Preferences>, database = db) {
  Object.assign(preferences, changes)
  // 先转成普通对象：Vue 的响应式数组无法直接存入 IndexedDB。
  await database.settings.put({ id: 'preferences', value: JSON.parse(JSON.stringify(preferences)) })
}

// 旧版本曾把 Anthropic API Key 存在本机（kotoba-ai）。API 补全已移除，启动时清掉，不再保留密钥。
export function clearStoredApiKey() {
  try { localStorage.removeItem('kotoba-ai') } catch { /* 存储不可用 */ }
}

export function backupOverdue(now = new Date()) {
  if (!preferences.backupAt) return true
  return now.getTime() - new Date(preferences.backupAt).getTime() > 14 * 86_400_000
}
