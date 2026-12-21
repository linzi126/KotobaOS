import { expect, test, type Page } from '@playwright/test'

async function add(page: Page, text: string, scene: string) {
  await page.goto('/#/add?mode=manual')
  await page.getByLabel('日语 *').fill(text)
  const chip = page.getByRole('button', { name: scene })
  if (await chip.getAttribute('aria-pressed') !== 'true') await chip.click()
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByText('已收录「' + text + '」')).toBeVisible()
}

test('场景读物：自动配例句、新收录自动加入、可隐藏中文、断网可读', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 839 })
  await add(page, '予約', '🍜 餐厅')
  await page.goto('/#/')
  await page.getByRole('link', { name: '📖 场景读物' }).click()
  await expect(page.getByRole('heading', { name: '场景读物 · 餐厅' })).toBeVisible()
  const booking = page.getByRole('article', { name: '予約' })
  await expect(booking).toContainText('ご予約はされていますか？')
  await expect(booking).toContainText('来源：Tatoeba')
  await expect(booking.locator('.reader-zh').first()).toBeVisible()

  await add(page, '縁起物', '🍜 餐厅')
  await page.goto('/#/read')
  await expect(page.getByRole('article')).toHaveCount(2)
  await expect(page.getByRole('article', { name: '縁起物' })).toContainText('暂无例句')
  await page.getByRole('button', { name: '隐藏中文' }).click()
  await expect(page.locator('.reader-zh')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(412)

  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await expect(booking).toContainText('ご予約はされていますか？')
  await page.context().setOffline(true)
  await page.reload()
  await expect(booking).toContainText('ご予約はされていますか？')
  await expect(page.getByRole('button', { name: '显示中文' })).toBeVisible()
  await page.context().setOffline(false)
  await booking.locator('.reader-ja a').first().click()
  await expect(page.getByRole('heading', { name: '予約', level: 1 })).toBeVisible()
})
