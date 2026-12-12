import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'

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
      meanings: [{ zh: '回滚', ja: '', qualifier: '系统运维' }, { zh: '恢复旧版本', ja: '', qualifier: '' }], tags: ['系统运维', 'IT'], examples: [],
    }],
  }))
  await page.getByRole('button', { name: '验证并预览' }).click()
  await expect(page.getByLabel('中文释义').first()).toHaveValue('回滚')
  await page.getByRole('button', { name: '确认所选候选入库' }).click()
  await expect(page.getByRole('heading', { name: '知识库' })).toBeVisible()
  await expect(page.locator('article rt')).toHaveText('きりもどす')
  await page.getByRole('link', { name: '场景', exact: true }).click()
  await page.getByLabel('标签', { exact: true }).selectOption('domain:ops')
  await page.getByLabel('搜索知识').fill('恢复旧版本')
  await page.getByLabel('同时包含标签').selectOption('domain:food')
  await expect(page.locator('article')).toHaveCount(0)
  await page.getByLabel('同时包含标签').selectOption('domain:it')
  await expect(page.locator('article')).toHaveCount(1)
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出知识 CSV' }).click()
  const downloaded = await downloading
  const csv = await readFile((await downloaded.path())!, 'utf8')
  expect(csv).toContain('expression,kana,kind,zh,ja,source,encounters,en')
  expect(csv).toContain('切り戻す,きりもどす,word,回滚')
  await page.getByLabel('振假名').selectOption('test')
  await expect(page.locator('article rt')).toHaveCount(0)
  await page.getByRole('button', { name: '显示假名' }).click()
  await expect(page.locator('article rt')).toHaveText('きりもどす')
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
})

test('场景统计、专项错题记录与主题持久化', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/')
  await page.getByRole('button', { name: '主题 · 跟随系统' }).click()
  await page.getByRole('button', { name: '主题 · 浅色' }).click()
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.getByLabel('日语原文').fill('お通し')
  await page.getByRole('button', { name: '保存到收件箱' }).click()
  await expect(page.getByRole('status')).toHaveText('已保存到收件箱。')
  await page.getByRole('link', { name: '收件箱', exact: true }).click()
  await page.getByRole('link', { name: '整理这条原文' }).click()
  await page.getByRole('button', { name: '添加释义' }).click()
  await page.getByLabel('中文释义').first().fill('餐前小菜')
  await page.getByRole('button', { name: '确认所选候选入库' }).click()
  await page.getByRole('link', { name: '场景', exact: true }).click()
  await page.getByRole('button', { name: '餐厅', exact: true }).click()
  await expect(page.locator('.scene-stats dd').first()).toHaveText('1')
  await page.getByRole('link', { name: '开始场景练习' }).click()
  await expect(page.getByRole('heading', { name: '餐前小菜' })).toBeVisible()
  await page.getByLabel('你的答案').fill('ごはん')
  await page.getByRole('button', { name: '提交答案' }).click()
  await expect(page.getByRole('status')).toContainText('已记录到错题')
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  await page.goto('/#/mistakes')
  await expect(page.getByText('ごはん', { exact: false })).toBeVisible()
})
