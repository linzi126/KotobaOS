import { test, expect } from '@playwright/test'
import { knowledgeSearchFields, relatedSearchFields, searchGrams } from '../../src/data/search-keys'

test('50,000 条知识的分页、筛选、到期队列及备份往返', async ({ page, browser, baseURL }) => {
  test.setTimeout(180_000)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '我的日语词库' })).toBeVisible()
  const grams = Array.from({ length: 50_000 }, (_, index) => searchGrams({
    expression: '試験語' + index, zh: index === 1 ? '唯一命中词' : '测试词',
  }, knowledgeSearchFields))
  const encounter = { id: 'perf-encounter', itemId: 'perf-00001', context: '共有サーバーの点検記録', source: '旧保守手順書', createdAt: '2026-02-01T00:00:00.000Z' }
  const seedMs = await page.evaluate(async ({ grams, encounter }) => {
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
          const tx = database.transaction(['knowledge', 'cards', 'knowledgeTags', 'tags', 'encounters'], 'readwrite')
          tx.oncomplete = () => resolve()
          tx.onerror = () => reject(tx.error)
          tx.onabort = () => reject(tx.error)
          for (let index = start; index < start + 1000; index++) {
            const itemId = 'perf-' + String(index).padStart(5, '0')
            tx.objectStore('knowledge').add({
              ...itemBase, id: itemId, expression: '試験語' + index, createdAt, updatedAt: createdAt,
              zh: index === 1 ? '唯一命中词' : '测试词', searchGrams: grams[index],
              encounters: index === 2 ? 8 : 1, stage: index === 3 ? 4 : 0,
            })
            tx.objectStore('cards').add({
              id: 'card-' + itemId, itemId, mode: 'recall', due, updatedAt: due, scheduler: 'fsrs', schedulerVersion: 'test',
              state: { due, last_review: null, stability: 0, difficulty: 0, scheduled_days: 0, learning_steps: 0, reps: 0, lapses: 0, state: 0 },
            })
          }
          if (start === 0) {
            tx.objectStore('tags').add({ id: 'domain:ops', dimension: 'domain', label: '系统运维', aliases: [], parentId: null })
            tx.objectStore('knowledgeTags').add({ id: 'perf-tag', itemId: 'perf-00001', tagId: 'domain:ops', meaningId: null, confirmed: true, confidence: null })
            tx.objectStore('encounters').add(encounter)
          }
        })
      }
      return Math.round(performance.now() - started)
    } finally { database.close() }
  }, { grams, encounter: { ...encounter, searchGrams: searchGrams(encounter, relatedSearchFields.encounters) } })
  await page.getByRole('link', { name: '知识库', exact: true }).click()
  await expect(page.locator('article')).toHaveCount(30, { timeout: 10_000 })
  await page.getByText('筛选与管理', { exact: true }).click()
  await page.getByLabel('排序', { exact: true }).selectOption('encounters')
  await expect(page.locator('article h2').first()).toHaveText('試験語2')
  await page.getByLabel('排序', { exact: true }).selectOption('stage')
  await expect(page.locator('article h2').first()).toHaveText('試験語3')
  await page.getByLabel('排序', { exact: true }).selectOption('updatedAt')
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
  await page.getByText('学习设置', { exact: true }).click()
  await expect(page.getByText(/新词 50000/)).toBeVisible()
  const queueMs = Date.now() - queueStart
  await page.goto('/#/backup')
  const exportStart = Date.now()
  const downloadEvent = page.waitForEvent('download')
  await page.getByRole('button', { name: '下载 JSON 备份' }).click()
  const backupFile = await (await downloadEvent).path()
  const exportMs = Date.now() - exportStart
  const restored = await browser.newContext({ baseURL })
  try {
    const other = await restored.newPage()
    await other.goto('/#/backup')
    const previewStart = Date.now()
    await other.getByLabel('选择 Kotoba OS 备份').setInputFiles(backupFile!)
    await expect(other.getByText('知识点 50000', { exact: true })).toBeVisible({ timeout: 30_000 })
    await expect(other.getByText('学习卡 50000', { exact: true })).toBeVisible()
    const previewMs = Date.now() - previewStart
    const restoreStart = Date.now()
    await other.getByRole('button', { name: '确认合并' }).click()
    await expect(other.getByText(/新增 100003 条/)).toBeVisible({ timeout: 60_000 })
    const restoreMs = Date.now() - restoreStart
    await other.getByRole('link', { name: '知识库', exact: true }).click()
    await other.getByLabel('搜索知识').fill('唯一命中词')
    await expect(other.locator('article')).toHaveCount(1)
    await expect(other.locator('article')).toContainText('試験語1')
    await other.getByLabel('搜索知识').fill('存在しない遭遇')
    await expect(other.locator('article')).toHaveCount(0)
    await other.getByLabel('搜索知识').fill('共有サーバーの点検記録')
    await expect(other.locator('article h2')).toHaveText('試験語1')
    await other.getByRole('link', { name: '学习', exact: true }).click()
    await other.getByText('学习设置', { exact: true }).click()
    await expect(other.getByText(/新词 50000/)).toBeVisible()
    console.log(JSON.stringify({ seedMs, searchMs, filterMs, queueMs, exportMs, previewMs, restoreMs }))
  } finally { await restored.close() }
})
