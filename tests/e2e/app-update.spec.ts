import { readFileSync } from 'node:fs'
import { test, expect } from '@playwright/test'
import { latestReleaseNotes } from '../../src/data/app-update'

const notes = latestReleaseNotes(readFileSync('CHANGELOG.md', 'utf8'))!

test('升级后显示本次更新内容，关闭后不再出现，首次打开不提示', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 915 })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '我的日语场景地图' })).toBeVisible()
  await expect(page.getByRole('heading', { name: '已升级到新版本' })).toHaveCount(0)
  await page.evaluate(() => localStorage.setItem('kotoba-app-version', 'old-version'))
  await page.reload()
  const notice = page.getByRole('status').filter({ has: page.getByRole('heading', { name: '已升级到新版本' }) })
  await expect(notice).toContainText('本次更新：' + notes.title)
  await expect(notice.getByRole('listitem').first()).toHaveText(notes.items[0])
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(412)
  await notice.getByRole('button', { name: '知道了' }).click()
  await expect(notice).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('heading', { name: '我的日语场景地图' })).toBeVisible()
  await expect(page.getByRole('heading', { name: '已升级到新版本' })).toHaveCount(0)
})
