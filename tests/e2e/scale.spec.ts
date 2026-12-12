import { test, expect } from '@playwright/test'

test('50,000 条知识的分页、筛选与到期队列', async ({ page }) => {
  test.setTimeout(75_000)
  await page.goto('/')
  await expect(page.getByText('待整理', { exact: true })).toBeVisible()
  const seedMs = await page.evaluate(async () => {
    const started = performance.now()
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('kotoba-os')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const itemBase = {
      kind: 'word', original: '', kana: '', ruby: [], zh: '', ja: '', partOfSpeech: '',
      collocations: [], synonyms: [], antonyms: [], restrictions: [], scenes: [], register: '',
      source: '', context: '', notes: '', favorite: false, stage: 0, encounters: 1, provenance: 'manual', confirmed: true,
    }
    const createdAt = '2026-01-01T00:00:00.000Z'
    const due = createdAt
    try {
      for (let start = 0; start < 50_000; start += 1000) {
        await new Promise<void>((resolve, reject) => {
          const tx = database.transaction(['knowledge', 'cards', 'knowledgeTags', 'tags'], 'readwrite')
          tx.oncomplete = () => resolve()
          tx.onerror = () => reject(tx.error)
          tx.onabort = () => reject(tx.error)
          for (let index = start; index < start + 1000; index++) {
            const itemId = 'perf-' + String(index).padStart(5, '0')
            tx.objectStore('knowledge').add({
              ...itemBase, id: itemId, expression: '試験語' + index, createdAt, updatedAt: createdAt,
              zh: index === 1 ? '唯一命中词' : '测试词',
            })
            tx.objectStore('cards').add({
              id: 'card-' + itemId, itemId, mode: 'recall', due, updatedAt: due, scheduler: 'fsrs', schedulerVersion: 'test',
              state: { due, last_review: null, stability: 0, difficulty: 0, scheduled_days: 0, learning_steps: 0, reps: 0, lapses: 0, state: 0 },
            })
          }
          if (start === 0) {
            tx.objectStore('tags').add({ id: 'domain:ops', dimension: 'domain', label: '系统运维', aliases: [], parentId: null })
            tx.objectStore('knowledgeTags').add({ id: 'perf-tag', itemId: 'perf-00001', tagId: 'domain:ops', meaningId: null, confirmed: true, confidence: null })
          }
        })
      }
      return Math.round(performance.now() - started)
    } finally { database.close() }
  })
  await page.getByRole('link', { name: '知识库', exact: true }).click()
  await expect(page.locator('article')).toHaveCount(30, { timeout: 10_000 })
  const searchStart = Date.now()
  await page.getByLabel('搜索知识').fill('唯一命中词')
  await expect(page.locator('article')).toHaveCount(1, { timeout: 10_000 })
  await expect(page.locator('article')).toContainText('試験語1')
  const searchMs = Date.now() - searchStart
  const filterStart = Date.now()
  await page.getByLabel('标签', { exact: true }).selectOption('domain:ops')
  await page.getByLabel('搜索知识').fill('')
  await expect(page.locator('article')).toHaveCount(1, { timeout: 10_000 })
  const filterMs = Date.now() - filterStart
  const queueStart = Date.now()
  await page.getByRole('link', { name: '学习', exact: true }).click()
  await expect(page.getByRole('heading', { name: '主动回忆' })).toBeVisible({ timeout: 10_000 })
  await expect(page.getByText(/此模式到期 50000 张/)).toBeVisible()
  console.log(JSON.stringify({ seedMs, searchMs, filterMs, queueMs: Date.now() - queueStart }))
})
