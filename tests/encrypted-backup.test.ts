import 'fake-indexeddb/auto'
import { expect, it } from 'vitest'
import { KotobaDB, capture } from '../src/data/db'
import { exportBackup } from '../src/data/backup'
import { decryptBackup, encryptBackup, isEncryptedBackup } from '../src/data/backup-crypto'
import { backupReminderDue } from '../src/data/storage-preferences'

it('以随机盐和 IV 加密，拒绝错误口令和篡改，解密后保持全部内容', async () => {
  const db = new KotobaDB('encrypted-backup')
  try {
    await capture('振假名の確認', '示例', db)
    const snapshot = await exportBackup(db)
    const password = 'test-only backup phrase'
    const first = await encryptBackup(snapshot, password)
    const second = await encryptBackup(snapshot, password)
    expect(isEncryptedBackup(first)).toBe(true)
    expect(first.salt).not.toBe(second.salt)
    expect(first.iv).not.toBe(second.iv)
    expect(JSON.stringify(first)).not.toContain('振假名')
    await expect(decryptBackup(first, 'different password')).rejects.toThrow('口令不正确')
    const altered = { ...first, ciphertext: (first.ciphertext[0] === 'A' ? 'B' : 'A') + first.ciphertext.slice(1) }
    await expect(decryptBackup(altered, password)).rejects.toThrow('备份文件已损坏')
    await expect(decryptBackup({ ...first, iterations: 1 }, password)).rejects.toThrow('格式或版本')
    await expect(decryptBackup(first, password)).resolves.toEqual(snapshot)
  } finally { await db.delete() }
})

it('提醒只在到期或尚无备份时产生，支持关闭', () => {
  const now = Date.parse('2026-12-12T00:00:00Z')
  expect(backupReminderDue({ reminderDays: 7 }, now)).toBe(true)
  expect(backupReminderDue({ reminderDays: 0 }, now)).toBe(false)
  expect(backupReminderDue({ reminderDays: 7, exportedAt: '2026-12-06T00:00:00Z' }, now)).toBe(false)
  expect(backupReminderDue({ reminderDays: 7, exportedAt: '2026-12-05T00:00:00Z' }, now)).toBe(true)
})
