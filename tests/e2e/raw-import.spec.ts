import { expect, test } from '@playwright/test'

test('50,000 条原文文件导入和分页', async ({ page }) => {
  test.setTimeout(100_000)
  const count = 50_000
  const input = Array.from({ length: count }, (_, index) => '日本語の原文 ' + index).join('\n')
  await page.goto('/#/inbox')
  await page.getByText('批量导入原文', { exact: true }).click()
  const previewAt = Date.now()
  await page.getByLabel('选择原文文件').setInputFiles({
    name: '日本語.txt', mimeType: 'text/plain', buffer: Buffer.from(input),
  })
  await expect(page.getByText('日本語.txt · 50000 条')).toBeVisible()
  const previewMs = Date.now() - previewAt
  await expect(page.locator('article')).toHaveCount(0)
  await page.evaluate(() => {
    // Record the largest in-flight batch visible to the UI without relying on sleep.
    const watch = new MutationObserver(() => {
      const bar = document.querySelector('progress')
      if (bar) document.documentElement.dataset.testImportProgress = String(bar.value)
    })
    watch.observe(document.body, { subtree: true, attributes: true, childList: true, attributeFilter: ['value'] })
  })
  const saveAt = Date.now()
  await page.getByRole('button', { name: '确认导入原文' }).click()
  await expect(page.getByText('已收录 50000 条原文。')).toBeVisible({ timeout: 60_000 })
  const saveMs = Date.now() - saveAt
  await expect(page.locator('html')).toHaveAttribute('data-test-import-progress', String(count))
  await expect(page.locator('article')).toHaveCount(30)
  await page.getByRole('button', { name: '下一页' }).click()
  await expect(page.getByText('第 2 页 / 共 1667 页')).toBeVisible()
  await page.reload()
  await expect(page.getByText('第 1 页 / 共 1667 页')).toBeVisible()
  await expect(page.locator('article')).toHaveCount(30)
  console.log(JSON.stringify({ rawImportCount: count, previewMs, saveMs }))
})
