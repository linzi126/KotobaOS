import { expect, test } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

test.use({ hasTouch: true, reducedMotion: 'reduce' })

test('手机底栏、上拉面板、触屏与桌面切换', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 })
  await page.goto('/')
  const nav = page.getByRole('navigation', { name: '底部导航' })
  const more = nav.getByRole('button', { name: '更多', exact: true })
  const sheet = page.getByRole('dialog', { name: '更多功能' })
  const close = sheet.getByRole('button', { name: '关闭更多功能' })
  await expect(nav.getByRole('link')).toHaveCount(3)
  await expect(nav.locator('svg')).toHaveCount(4)
  await expect(nav.getByRole('link', { name: '首页' })).toHaveAttribute('aria-current', 'page')
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  const size = (await more.boundingBox())!
  expect(size.width).toBeGreaterThanOrEqual(44)
  expect(size.height).toBeGreaterThanOrEqual(44)
  await more.tap()
  await expect(sheet).toBeVisible()
  await expect(close).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(sheet).not.toBeVisible()
  await expect(more).toBeFocused()

  await more.tap()
  await sheet.getByRole('link', { name: '统计', exact: true }).tap()
  await expect(page.getByRole('heading', { name: '学习统计' })).toBeVisible()
  await expect(sheet).not.toBeVisible()
  await expect(more).toHaveClass(/tab-current/)
  await nav.getByRole('link', { name: '学习', exact: true }).tap()
  await expect(page.getByRole('heading', { name: '今日复习' })).toBeVisible()
  await expect(nav.getByRole('link', { name: '学习', exact: true })).toHaveAttribute('aria-current', 'page')
  await page.getByRole('link', { name: '单词听写', exact: true }).click()
  await expect(nav.getByRole('link', { name: '学习', exact: true })).toHaveAttribute('aria-current', 'location')

  await more.tap()
  const handle = await sheet.locator('.sheet-grip').boundingBox()
  expect(handle).toBeTruthy()
  if (handle) {
    await page.mouse.move(handle.x + handle.width / 2, handle.y + 4)
    await page.mouse.down()
    await page.mouse.move(handle.x + handle.width / 2, handle.y + 60, { steps: 4 })
    await page.mouse.up()
  }
  await expect(sheet).not.toBeVisible()
  await more.tap()
  await page.touchscreen.tap(15, 90)
  await expect(sheet).not.toBeVisible()

  const shots = process.env.KOTOBA_UI_SHOTS
  if (shots) {
    await page.setViewportSize({ width: 390, height: 844 })
    await nav.getByRole('link', { name: '首页' }).tap()
    await expect(page.getByRole('heading', { name: '我的日语词库' })).toBeVisible()
    await mkdir(shots, { recursive: true })
    await page.screenshot({ path: join(shots, 'mobile-tab-bar.png'), animations: 'disabled' })
    await more.tap()
    await expect(sheet).toBeVisible()
    await page.screenshot({ path: join(shots, 'mobile-more-sheet.png'), animations: 'disabled' })
  } else {
    await more.tap()
  }
  await page.setViewportSize({ width: 1150, height: 850 })
  await expect(sheet).not.toBeVisible()
  await expect(more).not.toBeVisible()
  await expect(page.getByRole('navigation', { name: '主导航' }).getByRole('link')).toHaveCount(3)
})
