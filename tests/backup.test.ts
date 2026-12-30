import 'fake-indexeddb/auto'
import { Rating } from 'ts-fsrs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { exportBackup, parseBackup, previewRestore, readBackupFile, restoreBackup, undoLastRestore } from '../src/data/backup'
import { decryptBackup, encryptBackup, isEncryptedBackup } from '../src/data/backup-crypto'
import { KotobaDB } from '../src/data/db'
import { addEntry, updateEntry, type EntryInput } from '../src/data/entries'
import { gradeEntry } from '../src/data/review'
import { saveScene } from '../src/data/scenes'

const base: EntryInput = { text: '', reading: '', meaning: '', example: '', exampleMeaning: '', note: '', source: '', sceneIds: [] }
let source: KotobaDB
let target: KotobaDB
beforeEach(() => {
  source = new KotobaDB('backup-a-' + crypto.randomUUID())
  target = new KotobaDB('backup-b-' + crypto.randomUUID())
})
afterEach(async () => { await source.delete(); await target.delete() })

describe('备份与恢复', () => {
  it('完整导出并在另一台设备恢复；再次恢复全部相同；可以撤销', async () => {
    const scene = await saveScene({ name: '餐厅', icon: '🍜', group: '生活' }, source)
    const entry = await addEntry({ ...base, text: 'お会計お願いします', meaning: '麻烦结账', sceneIds: [scene.id] }, source)
    await gradeEntry(entry.id, Rating.Good, 'recognize', source)
    const backup = parseBackup(JSON.parse(JSON.stringify(await exportBackup(source))))
    expect(backup.legacy).toBe(false)

    expect(await previewRestore(backup, target)).toMatchObject({ entries: { add: 1 }, scenes: { add: 1 }, reviewLog: { add: 1 } })
    expect(await restoreBackup(backup, target)).toEqual({ added: 3, updated: 0, kept: 0 })
    expect(await target.entries.get(entry.id)).toEqual(await source.entries.get(entry.id))
    expect((await previewRestore(backup, target)).entries).toEqual({ add: 0, same: 1, newer: 0, older: 0 })

    expect(await undoLastRestore(target)).toBe(true)
    expect(await target.entries.count()).toBe(0)
    expect(await target.reviewLog.count()).toBe(0)
  })

  it('同一条表达取较新的版本，本机较新的保留；撤销还原被覆盖的内容', async () => {
    const entry = await addEntry({ ...base, text: '見直す', meaning: '旧意思' }, source, new Date('2026-12-01T00:00:00Z'))
    await target.entries.put((await source.entries.get(entry.id))!)
    await updateEntry(entry.id, { ...base, text: '見直す', meaning: '新意思', kind: 'word' }, source, new Date('2026-12-05T00:00:00Z'))
    const newer = await exportBackup(source)
    expect(await restoreBackup(newer, target)).toMatchObject({ updated: 1 })
    expect((await target.entries.get(entry.id))?.meaning).toBe('新意思')
    await undoLastRestore(target)
    expect((await target.entries.get(entry.id))?.meaning).toBe('旧意思')

    await updateEntry(entry.id, { ...base, text: '見直す', meaning: '本机更新', kind: 'word' }, target, new Date('2026-12-09T00:00:00Z'))
    expect(await restoreBackup(newer, target)).toMatchObject({ kept: 1, updated: 0 })
    expect((await target.entries.get(entry.id))?.meaning).toBe('本机更新')
  })

  it('读取旧版（v1）备份并转换；拒绝无效文件', async () => {
    const legacy = {
      format: 'kotoba-os', version: 1, exportedAt: '2026-11-01T00:00:00.000Z',
      tables: {
        knowledge: [{ id: 'k-1', kind: 'word', expression: '大丈夫', kana: 'だいじょうぶ', zh: '没关系', favorite: false, createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z' }],
        inbox: [], meanings: [], examples: [], tags: [], knowledgeTags: [], cards: [], reviews: [],
      },
    }
    const parsed = parseBackup(legacy)
    expect(parsed.legacy).toBe(true)
    expect(parsed.entries[0]).toMatchObject({ id: 'k-1', text: '大丈夫', meaning: '没关系', reading: 'だいじょうぶ' })
    await restoreBackup(parsed, target)
    expect(await target.entries.count()).toBe(1)

    expect(() => parseBackup({ hello: 1 })).toThrow('不是ことば帖的备份文件')
    const good = await exportBackup(source)
    expect(() => parseBackup({ ...good, entries: [{ id: 'x' }] })).toThrow('无法通过校验')
    const entry = await addEntry({ ...base, text: 'テスト' }, source)
    const withOrphan = { ...(await exportBackup(source)), reviewLog: [{ id: 'r', entryId: 'missing', rating: 3, mode: 'recognize', before: entry.card, createdAt: entry.createdAt }] }
    expect(() => parseBackup(withOrphan)).toThrow('不存在的表达')
  })

  it('读取从 GitHub 下载的同步文件；选错文件时说明原因', async () => {
    await addEntry({ ...base, text: '見積もり' }, source)
    const backup = await exportBackup(source)
    const orphan = { id: 'r', entryId: 'missing', rating: 3, mode: 'recognize', before: backup.entries[0]!.card, createdAt: backup.exportedAt }
    const file = { format: 'kotoba-os-sync', version: 1, savedAt: backup.exportedAt, backup: { ...backup, reviewLog: [orphan], stories: undefined }, stories: [], deleted: {} }
    const parsed = parseBackup(readBackupFile(JSON.stringify(file)))
    expect(parsed.reviewLog).toEqual([])
    await restoreBackup(parsed, target)
    expect((await target.entries.toArray()).map(entry => entry.text)).toEqual(['見積もり'])
    // 同一份数据再导出、再恢复时没有变化。
    expect((await previewRestore(parsed, target)).entries).toMatchObject({ add: 0, same: 1 })
    expect(() => parseBackup({ format: 'kotoba-os-sync' })).toThrow('不是ことば帖的备份文件')
    expect(() => readBackupFile('<!DOCTYPE html>')).toThrow('这是一个网页')
    expect(() => readBackupFile('{"format":')).toThrow('不完整')
  })

  it('加密备份使用随机盐和 IV，拒绝错误口令与篡改，解密后内容一致', async () => {
    await addEntry({ ...base, text: '振り込み', meaning: '汇款' }, source)
    const snapshot = await exportBackup(source)
    const password = 'test-only backup phrase'
    const first = await encryptBackup(snapshot, password)
    const second = await encryptBackup(snapshot, password)
    expect(isEncryptedBackup(first)).toBe(true)
    expect(first.salt).not.toBe(second.salt)
    expect(JSON.stringify(first)).not.toContain('振り込み')
    await expect(decryptBackup(first, 'different password')).rejects.toThrow('口令不正确')
    const altered = { ...first, ciphertext: (first.ciphertext[0] === 'A' ? 'B' : 'A') + first.ciphertext.slice(1) }
    await expect(decryptBackup(altered, password)).rejects.toThrow('备份文件已损坏')
    expect(await decryptBackup(first, password)).toMatchObject({ entries: snapshot.entries, legacy: false })
  })
})
