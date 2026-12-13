import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { canReloadSafely, latestReleaseNotes, versionChange } from '../src/data/app-update'

describe('版本升级提示', () => {
  it('首次打开不提示，版本变化才提示', () => {
    expect(versionChange(null, 'abc')).toBe('first-run')
    expect(versionChange('abc', 'abc')).toBe('same')
    expect(versionChange('abc', 'def')).toBe('updated')
  })

  it('取最新一节更新日志的标题和要点', () => {
    const notes = latestReleaseNotes('# 变更记录\n\n## 新功能\n\n- 第一条\n- 第二条\n\n## 旧版本\n\n- 旧内容\n')
    expect(notes).toEqual({ title: '新功能', items: ['第一条', '第二条'] })
    expect(latestReleaseNotes('# 只有标题')).toBeUndefined()
    expect(latestReleaseNotes('## 多条\n- 1\n- 2\n- 3\n- 4\n- 5', 2)?.items).toEqual(['1', '2'])
  })

  it('仓库的 CHANGELOG 可以解析出最新版本说明', () => {
    const notes = latestReleaseNotes(readFileSync('CHANGELOG.md', 'utf8'))
    expect(notes?.title).toBeTruthy()
    expect(notes?.items.length).toBeGreaterThan(0)
  })

  it('有未保存输入时不自动刷新', () => {
    expect(canReloadSafely([])).toBe(true)
    expect(canReloadSafely(['', '  '])).toBe(true)
    expect(canReloadSafely(['', '差し支えない'])).toBe(false)
  })
})

describe('版本更新设置', () => {
  it('自动更新默认打开，只有明确关闭才关闭', async () => {
    const { parseAutoUpdate } = await import('../src/data/app-update')
    expect(parseAutoUpdate(null)).toBe(true)
    expect(parseAutoUpdate('on')).toBe(true)
    expect(parseAutoUpdate('off')).toBe(false)
  })

  it('时间显示为本地年月日时分，无效值显示破折号', async () => {
    const { formatTime } = await import('../src/data/app-update')
    expect(formatTime(new Date(2026, 11, 13, 9, 5).toISOString())).toBe('2026-12-13 09:05')
    expect(formatTime('')).toBe('—')
    expect(formatTime(undefined)).toBe('—')
    expect(formatTime('不是时间')).toBe('—')
  })
})
