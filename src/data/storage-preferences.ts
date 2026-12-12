const key = 'kotoba-backup-preferences-v1'
export const reminderIntervals = [0, 7, 14, 30] as const
export type ReminderInterval = typeof reminderIntervals[number]
export type BackupPreferences = { reminderDays: ReminderInterval; exportedAt?: string }

export function loadBackupPreferences(): BackupPreferences {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '{}')
    return {
      reminderDays: reminderIntervals.includes(value?.reminderDays) ? value.reminderDays : 7,
      exportedAt: typeof value?.exportedAt === 'string' && Number.isFinite(Date.parse(value.exportedAt)) ? value.exportedAt : undefined,
    }
  } catch {
    return { reminderDays: 7 }
  }
}

export function storeBackupPreferences(value: BackupPreferences) {
  localStorage.setItem(key, JSON.stringify(value))
}

export function backupReminderDue(preferences: BackupPreferences, now = Date.now()) {
  return preferences.reminderDays !== 0 && (!preferences.exportedAt
    || now - Date.parse(preferences.exportedAt) >= preferences.reminderDays * 86_400_000)
}
