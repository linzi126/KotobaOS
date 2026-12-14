import { expect, test } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

test.use({ hasTouch: true, reducedMotion: 'reduce' })

test('不同数量级的趋势、零值、峰值与触屏逐日查询', async ({ page }) => {
  const added = [3, 0, 7, 2, 0, 5, 8, 8, 12, 4, 8, 0, 15, 9]
  const reviewed = [18, 9, 24, 14, 0, 23, 42, 21, 89, 52, 36, 10, 66, 41]
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '我的日语词库' })).toBeVisible()
  await page.evaluate(async ({ added, reviewed }) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('kotoba-os')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(['knowledge', 'reviews', 'cards', 'inbox'], 'readwrite')
        const knowledge = tx.objectStore('knowledge')
        const reviews = tx.objectStore('reviews')
        const cards = tx.objectStore('cards')
        const inbox = tx.objectStore('inbox')
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
        for (let day = 0; day < added.length; day++) {
          const date = new Date()
          date.setHours(0, 0, 0, 0)
          date.setDate(date.getDate() - (added.length - 1 - day))
          const createdAt = date.toISOString()
          for (let i = 0; i < added[day]; i++) {
            const id = 'sample-' + day + '-' + i
            knowledge.add({
              id, kind: 'word', expression: '復習', original: '復習', kana: 'ふくしゅう', ruby: [],
              zh: '复习', ja: '', notes: '', partOfSpeech: '', collocations: [], synonyms: [], antonyms: [],
              restrictions: [], scenes: [], register: '', source: '', context: '', favorite: false, stage: 0,
              encounters: 1, provenance: 'manual', confirmed: true, createdAt, updatedAt: createdAt,
            })
            if (day === 13 && i < 6) cards.add({
              id: 'card-' + day + '-' + i, itemId: id, mode: 'recall', due: createdAt, updatedAt: createdAt,
              scheduler: 'fsrs', schedulerVersion: 'test', state: {
                due: createdAt, last_review: null, stability: 0, difficulty: 0,
                scheduled_days: 0, learning_steps: 0, reps: 0, lapses: 0, state: 0,
              },
            })
          }
          for (let i = 0; i < reviewed[day]; i++) reviews.add({
            id: 'review-' + day + '-' + i, itemId: 'sample-13-0', cardId: 'card-13-0',
            rating: 3, createdAt, snapshot: {},
          })
        }
        for (let i = 0; i < 3; i++) {
          const createdAt = new Date().toISOString()
          inbox.add({ id: 'inbox-' + i, raw: '今日は復習する。', source: '', status: 'pending', createdAt, updatedAt: createdAt })
        }
      })
    } finally { db.close() }
  }, { added, reviewed })

  const shots = process.env.KOTOBA_UI_SHOTS
  await page.reload()
  await expect(page.locator('.today-counts dd')).toHaveText(['0', '6'])
  if (shots) {
    await mkdir(shots, { recursive: true })
    await page.screenshot({ path: join(shots, 'home-desktop.png'), animations: 'disabled' })
  }
  await page.getByRole('button', { name: '更多', exact: true }).click()
  await page.getByRole('dialog', { name: '更多功能' }).getByRole('link', { name: '统计', exact: true }).click()
  const trend = page.getByRole('region', { name: '近 14 日新增与复习' })
  const totals = trend.locator('.trend-totals')
  const detail = trend.getByRole('complementary', { name: '单日数据' })
  await expect(totals.locator('dd')).toHaveText([added.reduce((a, b) => a + b) + '条', reviewed.reduce((a, b) => a + b) + '次'])
  await expect(detail.locator('dd')).toHaveText(['9', '41'])
  await detail.getByRole('button', { name: '前一天' }).click()
  await expect(detail.locator('dd')).toHaveText(['15', '66'])
  const chart = trend.locator('canvas')
  await expect(chart).toBeVisible()
  async function pickDate(index: number, touch = false) {
    const box = (await chart.boundingBox())!
    const x = box.x + 47 + (box.width - 62) * (index + .5) / 14
    const y = box.y + box.height * .7
    await (touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y))
  }
  await pickDate(8)
  await expect(detail.locator('dd')).toHaveText(['12', '89'])
  if (shots) await page.screenshot({ path: join(shots, 'analytics-desktop.png'), animations: 'disabled' })
  await pickDate(4)
  await expect(detail.locator('dd')).toHaveText(['0', '0'])

  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: '主题 · 跟随系统' }).click()
  await page.getByRole('button', { name: '主题 · 浅色' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await pickDate(8, true)
  await expect(detail.locator('dd')).toHaveText(['12', '89'])
  await trend.getByText('按日查看数据').click()
  await expect(trend.locator('tbody tr').nth(8).locator('td')).toHaveText(['12', '89'])
  if (shots) {
    await trend.getByText('按日查看数据').click()
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.screenshot({ path: join(shots, 'analytics-mobile-dark.png'), animations: 'disabled' })
  }
})
