import { readFileSync } from 'node:fs'
import { test, expect } from '@playwright/test'
import { latestReleaseNotes } from '../../src/data/app-update'

const notes = latestReleaseNotes(readFileSync('CHANGELOG.md', 'utf8'))!

test('手机“更多”里打开版本更新：显示版本、检查更新、切换自动更新', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 915 })
  await page.goto('/')
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.getByRole('button', { name: '更多' }).click()
  await page.getByRole('dialog').getByRole('link', { name: '版本更新' }).click()
  await expect(page.getByRole('heading', { name: '版本更新', level: 1 })).toBeVisible()
  await expect(page.getByTestId('app-version')).toHaveText(/\S+-\d{12}/)
  await expect(page.getByText(notes.title)).toBeVisible()
  await expect(page.getByTestId('last-checked')).toHaveText('—')
  await page.getByRole('button', { name: '检查更新' }).click()
  await expect(page.getByRole('status').filter({ hasText: '已是最新版本。' })).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('last-checked')).toHaveText(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/)
  const toggle = page.getByLabel('自动安装新版本')
  await expect(toggle).toBeChecked()
  await toggle.uncheck()
  await page.reload()
  await expect(page.getByLabel('自动安装新版本')).not.toBeChecked()
  await expect.poll(() => page.evaluate(() => localStorage.getItem('kotoba-auto-update'))).toBe('off')
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(412)
})

test('电脑宽度顶部导航可进入版本更新', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await page.getByRole('link', { name: '版本更新' }).click()
  await expect(page.getByRole('heading', { name: '版本更新', level: 1 })).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(1280)
})
