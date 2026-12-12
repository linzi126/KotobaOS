import { test, expect } from '@playwright/test'

test('入库后学习、恢复草稿并记录听写错题', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, value: class {} })
    const speech = new EventTarget()
    Object.assign(speech, {
      getVoices: () => [{ voiceURI: 'test-ja', name: '测试日语', lang: 'ja-JP', localService: true }],
      cancel: () => undefined,
      speak: (utterance: SpeechSynthesisUtterance) => {
        utterance.onstart?.call(utterance, new Event('start') as SpeechSynthesisEvent)
        setTimeout(() => utterance.onend?.call(utterance, new Event('end') as SpeechSynthesisEvent), 50)
      },
    })
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: speech })
  })
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/')
  await page.getByLabel('日语原文').fill('運用\n〜にほかならない')
  await page.getByRole('button', { name: '保存到收件箱' }).click()
  await expect(page.getByRole('status')).toHaveText('已保存到收件箱。')
  await page.getByRole('link', { name: '收件箱', exact: true }).click()
  await page.getByRole('link', { name: '整理这条原文' }).click()
  await page.getByRole('button', { name: '按行提取候选' }).click()
  await expect(page.getByRole('textbox', { name: '日语表达' })).toHaveCount(2)
  await page.getByLabel('假名', { exact: true }).first().fill('うんよう')
  await page.getByRole('button', { name: '确认所选候选入库' }).click()
  await page.getByRole('link', { name: '学习', exact: true }).click()
  await expect(page.getByRole('heading', { name: '主动回忆' })).toBeVisible()
  await page.getByRole('combobox', { name: '训练模式' }).selectOption('dictation')
  await page.getByLabel('可用时间（分钟）').fill('9')
  await page.getByLabel('可用时间（分钟）').blur()
  await expect(page.getByText(/本次完成 0 \/ 9 张/)).toBeVisible()
  await page.getByRole('checkbox', { name: '循环播放' }).check()
  await page.getByRole('button', { name: '播放日语' }).click()
  await expect(page.getByText(/本题已播放 (?:[2-9]|[1-9][0-9]+) 次/)).toBeVisible()
  await page.getByRole('button', { name: '停止播放' }).click()
  await page.getByLabel('输入听到的日文').fill('運動')
  await expect.poll(() => page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('kotoba-os')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    try {
      return await new Promise(resolve => {
        const request = database.transaction('sessions').objectStore('sessions').get('active-study:dictation')
        request.onsuccess = () => resolve(request.result?.state?.answer)
      })
    } finally { database.close() }
  })).toBe('運動')
  await page.reload()
  await expect(page.getByLabel('输入听到的日文')).toHaveValue('運動')
  await page.getByRole('button', { name: '核对答案' }).click()
  await expect(page.getByText('有差异。', { exact: false })).toBeVisible()
  await expect(page.getByRole('list', { name: '逐字差异' })).toContainText('写错 動 → 用')
  await page.getByRole('button', { name: '记录错题' }).click()
  await expect(page.getByText('已保存复习。', { exact: false })).toBeVisible()
  await expect(page.getByText(/本次完成 1 \/ 9 张/)).toBeVisible()
  await page.getByRole('button', { name: '暂停并返回' }).click()
  await page.getByRole('link', { name: '学习', exact: true }).click()
  await expect(page.getByText(/本次完成 1 \/ 9 张/)).toBeVisible()
  await page.getByRole('link', { name: '查看错题' }).click()
  await expect(page.getByRole('heading', { name: '错题记录' })).toBeVisible()
  await expect(page.locator('article')).toContainText('運動')
  await expect(page.locator('article')).toContainText('運用')
  await page.getByRole('button', { name: '开始变式复测' }).click()
  await expect(page.getByText('うんよう', { exact: true })).toBeVisible()
  await expect(page.locator('article')).not.toContainText('運用')
  await page.getByLabel('根据假名写出原表达').fill('運用')
  await page.getByRole('button', { name: '核对复测' }).click()
  await expect(page.getByRole('status')).toHaveText('正确。 参考：運用')
  await expect(page.getByText('已完成 1 次变式复测')).toBeVisible()
  await page.getByLabel('按错误类型查看').selectOption('听写错误')
  await page.locator('summary').filter({ hasText: /^错题原因$/ }).click()
  await page.getByLabel('错题原因').fill('没有区分长音。')
  await page.getByRole('button', { name: '保存错题原因' }).click()
  await expect(page.getByText('已保存错题原因。')).toBeVisible()
  await page.reload()
  await page.getByText('错题原因（已记录）', { exact: true }).click()
  await expect(page.getByLabel('错题原因')).toHaveValue('没有区分长音。')
  await page.getByRole('link', { name: '知识库', exact: true }).click()
  await page.locator('article').filter({ hasText: '運用' }).getByRole('button', { name: '知识详情' }).click()
  await page.getByText('实际用语日志', { exact: true }).click()
  await page.getByLabel('实际表达').fill('この仕組みを運用します。')
  await page.getByRole('button', { name: '保存使用记录' }).click()
  await expect(page.getByRole('status')).toHaveText('已保存实际使用记录。')
  await page.getByRole('link', { name: '统计', exact: true }).click()
  await expect(page.getByRole('heading', { name: '学习统计' })).toBeVisible()
  await expect(page.getByText('50%（1/2）')).toBeVisible()
  await page.getByText('按日查看数据').click()
  await expect(page.locator('tbody tr')).toHaveCount(14)
  await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('kotoba-os')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = database.transaction('mistakes', 'readwrite')
        const store = tx.objectStore('mistakes')
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
        const request = store.getAll()
        request.onsuccess = () => {
          const existing = request.result[0]
          for (let i = 0; i < 21; i++) {
            store.add({ ...existing, id: 'pagination-' + i, category: '主动回忆失败', reason: '', retestIds: [] })
          }
        }
      })
    } finally { database.close() }
  })
  await page.goto('/#/mistakes')
  await page.getByLabel('按错误类型查看').selectOption('主动回忆失败')
  await expect(page.locator('article')).toHaveCount(20)
  await page.getByRole('button', { name: '下一页' }).click()
  await expect(page.locator('article')).toHaveCount(1)
  await expect(page.getByText('第 2 页')).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
})
