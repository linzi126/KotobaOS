import { expect, test } from '@playwright/test'

test('插图和拆开看：单词配图，句子拆成词，点没收录的词去查词典', async ({ page }) => {
  await page.goto('/#/add?mode=manual')
  for (const [text, meaning, kind, example] of [['予約', '预约', '单词', '四人で予約したいのですが。'], ['お会計お願いします', '麻烦结账', '句子', '']] as const) {
    await page.getByLabel('日语 *').fill(text)
    await page.getByRole('button', { name: kind, exact: true }).click()
    await page.getByLabel('中文意思').fill(meaning)
    if (example) {
      await page.getByText('原句、备注和来源').click()
      await page.getByLabel('遇到时的原句 / 例句').fill(example)
    }
    await page.getByRole('button', { name: '保存', exact: true }).click()
    await expect(page.getByText('已收录「' + text + '」')).toBeVisible()
  }

  const drawn = (selector: string) => page.locator(selector).first().evaluate((image: HTMLImageElement) => image.decode().then(() => image.naturalWidth))
  await page.goto('/#/library')
  await expect(page.locator('.entry-row')).toHaveCount(2)
  await expect(page.locator('.entry-row .picture img')).toHaveCount(2)
  expect(await drawn('.entry-row .picture img')).toBeGreaterThan(0)

  // 单词页：大图，例句里标出这个词，不拆。
  await page.locator('.entry-row').filter({ hasText: '预约' }).getByRole('link').first().click()
  await expect(page.getByRole('heading', { level: 1, name: '予約' })).toBeVisible()
  expect(await drawn('.ec-head .picture img')).toBeGreaterThan(0)
  await expect(page.locator('.ec-example mark')).toHaveText('予約')
  await expect(page.getByRole('region', { name: '拆开看' })).toHaveCount(0)

  // 句子页：拆成词，没收录的点开查词典。
  await page.goto('/#/library')
  await page.locator('.entry-row').filter({ hasText: '麻烦结账' }).getByRole('link').first().click()
  const words = page.getByRole('region', { name: '拆开看' })
  await expect(words.getByRole('link')).toHaveCount(2)
  await expect(words.getByRole('link', { name: /会計.*かいけい.*结账/ })).toBeVisible()
  await words.getByRole('link', { name: /会計/ }).click()
  await expect(page.getByLabel(/输入日语/)).toHaveValue('会計')
})

test('认日语的题先不给图，看到答案才出现', async ({ page }) => {
  await page.goto('/#/add?mode=manual')
  await page.getByLabel('日语 *').fill('予約')
  await page.getByLabel('中文意思').fill('预约')
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByText('已收录「予約」')).toBeVisible()
  await page.goto('/#/review')
  await expect(page.locator('.review-card .target')).toHaveText(/予約/)
  await expect(page.locator('.review-card .picture')).toHaveCount(0)
  await page.getByRole('button', { name: /显示答案/ }).click()
  await expect(page.locator('.review-card .picture img')).toBeVisible()
})
