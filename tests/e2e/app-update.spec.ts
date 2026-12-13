import { readFileSync, writeFileSync } from 'node:fs'
import { test, expect } from '@playwright/test'
import { latestReleaseNotes } from '../../src/data/app-update'

const notes = latestReleaseNotes(readFileSync('CHANGELOG.md', 'utf8'))!

test('升级后显示本次更新内容，关闭后不再出现，首次打开不提示', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 915 })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '日语学习工作台' })).toBeVisible()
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
  await expect(page.getByRole('heading', { name: '日语学习工作台' })).toBeVisible()
  await expect(page.getByRole('heading', { name: '已升级到新版本' })).toHaveCount(0)
})

test('发布新版本后提示更新，点击立即更新后切换到新版本', async ({ page }) => {
  const swPath = 'dist/sw.js'
  const original = readFileSync(swPath, 'utf8')
  try {
    await page.goto('/')
    await page.evaluate(() => navigator.serviceWorker.ready)
    await page.reload()
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
    await expect(page.getByRole('heading', { name: '发现新版本' })).toHaveCount(0)
    writeFileSync(swPath, original + '\n// 模拟新发布的版本\n')
    await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())?.update() })
    const banner = page.getByRole('status').filter({ has: page.getByRole('heading', { name: '发现新版本' }) })
    await expect(banner).toBeVisible({ timeout: 15_000 })
    const reloaded = page.waitForEvent('framenavigated')
    await banner.getByRole('button', { name: '立即更新' }).click()
    await reloaded
    await expect(page.getByRole('heading', { name: '日语学习工作台' })).toBeVisible()
    await expect(page.getByRole('heading', { name: '发现新版本' })).toHaveCount(0)
    expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.waiting ?? null)).toBeNull()
  } finally {
    writeFileSync(swPath, original)
  }
})
