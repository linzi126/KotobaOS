import { test, expect } from '@playwright/test'

test('备份提醒、持久化申请和加密备份预览恢复', async ({ browser, page, baseURL }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.storage, 'persisted', { value: async () => false })
    Object.defineProperty(navigator.storage, 'persist', { value: async () => true })
  })
  await page.goto('/')
  await page.getByLabel('日语原文').fill('議事録の確認')
  await page.getByText('稍后整理或补充来源', { exact: true }).click()
  await page.getByRole('button', { name: '保存到收件箱' }).click()
  await expect(page.getByRole('link', { name: '备份学习记录' })).toBeVisible()
  await page.getByRole('link', { name: '备份学习记录' }).click()
  await page.getByRole('button', { name: '申请持久化存储' }).click()
  await expect(page.getByText('浏览器已批准持久化存储。')).toBeVisible()
  await page.getByText('下载加密备份', { exact: true }).click()
  const password = 'test-only secure backup'
  await page.getByLabel('加密口令', { exact: true }).fill(password)
  await page.getByLabel('再次输入加密口令').fill(password)
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: '下载加密 JSON' }).click()
  const download = await downloading
  expect(download.suggestedFilename()).toMatch(/\.encrypted\.json$/)
  await expect(page.getByText('已生成加密 JSON 备份。')).toBeVisible()
  await page.getByRole('link', { name: '首页', exact: true }).click()
  await expect(page.getByRole('link', { name: '备份学习记录' })).toHaveCount(0)
  const other = await browser.newContext({ baseURL })
  try {
    const restore = await other.newPage()
    await restore.goto('/#/backup')
    await restore.getByLabel('选择 Kotoba OS 备份').setInputFiles((await download.path())!)
    await restore.getByLabel('备份口令', { exact: true }).fill('bad password')
    await restore.getByRole('button', { name: '解密并预览' }).click()
    await expect(restore.getByText('口令不正确，或备份文件已损坏。')).toBeVisible()
    await expect(restore.getByRole('button', { name: '确认合并' })).toHaveCount(0)
    await restore.getByLabel('备份口令', { exact: true }).fill(password)
    await restore.getByRole('button', { name: '解密并预览' }).click()
    await expect(restore.getByRole('heading', { name: '备份预览' })).toBeVisible()
    await restore.getByRole('button', { name: '确认合并' }).click()
    await expect(restore.getByText(/新增 1 条/)).toBeVisible()
    await restore.goto('/#/inbox')
    await expect(restore.locator('.raw-text')).toHaveText('議事録の確認')
  } finally { await other.close() }
})
