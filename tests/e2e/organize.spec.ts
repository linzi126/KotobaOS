import { test, expect } from '@playwright/test'

test('从批量原文、AI 候选预览到场景搜索', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/#/inbox')
  await page.getByText('批量导入原文', { exact: true }).click()
  await page.getByLabel('选择原文文件').setInputFiles({
    name: '工作.txt', mimeType: 'text/plain', buffer: Buffer.from('切り戻す\nお通し'),
  })
  await expect(page.getByRole('heading', { name: '导入预览' })).toBeVisible()
  await expect(page.locator('article.inbox-row')).toHaveCount(0)
  await page.getByRole('button', { name: '确认导入原文' }).click()
  await expect(page.locator('article.inbox-row')).toHaveCount(2)
  await page.locator('article.inbox-row').filter({ hasText: '切り戻す' }).getByRole('link', { name: '整理这条原文' }).click()
  await expect(page.getByLabel('系统运维')).toBeChecked()
  await page.getByText('用 AI 补全（手动复制）', { exact: true }).click()
  const inboxId = new URL(page.url()).hash.split('/').at(-1)
  await page.getByLabel('候选 JSON').fill(JSON.stringify({
    schemaVersion: 1,
    items: [{
      inboxId, expression: '切り戻す', kind: 'word', kana: 'きりもどす',
      meanings: [{ zh: '回滚', ja: '', qualifier: '系统运维' }], tags: ['系统运维'], examples: [],
    }],
  }))
  await page.getByRole('button', { name: '验证并预览' }).click()
  await expect(page.getByLabel('中文释义')).toHaveValue('回滚')
  await page.getByRole('button', { name: '确认所选候选入库' }).click()
  await expect(page.getByRole('heading', { name: '知识库' })).toBeVisible()
  await expect(page.locator('article rt')).toHaveText('きりもどす')
  await page.getByRole('link', { name: '场景', exact: true }).click()
  await page.getByLabel('标签', { exact: true }).selectOption('domain:ops')
  await page.getByLabel('搜索知识').fill('回滚')
  await expect(page.locator('article')).toHaveCount(1)
  await page.getByLabel('振假名').selectOption('test')
  await expect(page.locator('article rt')).toHaveCount(0)
  await page.getByRole('button', { name: '显示假名' }).click()
  await expect(page.locator('article rt')).toHaveText('きりもどす')
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
})
