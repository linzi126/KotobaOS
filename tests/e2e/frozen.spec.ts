import { chromium, expect, test, type Page } from '@playwright/test'

// 手机会冻结切走的页面。冻在读写到一半时，词库一直锁着，别的页面一写就卡住，再切换界面也跟着卡。

/** 切到别的应用、再回来。 */
const show = (page: Page, state: 'hidden' | 'visible') => page.evaluate(state => {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
  document.dispatchEvent(new Event('visibilitychange'))
}, state)
async function add(page: Page, text: string, meaning: string) {
  await page.goto('/#/add?mode=manual')
  await page.getByLabel('日语 *').fill(text)
  await page.getByLabel('中文意思').fill(meaning)
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByText('已收录「' + text + '」')).toBeVisible()
}

test.describe('看不见的页面', () => {
  test.use({ serviceWorkers: 'block' })
  /** 记下页面打开和读写数据库的次数。 */
  const count = () => {
    const counter = Object.assign(window, { touched: 0 })
    for (const [owner, name] of [[IDBFactory.prototype, 'open'], [IDBDatabase.prototype, 'transaction']] as const) {
      const original = (owner as unknown as Record<string, (...args: unknown[]) => unknown>)[name]!
      Object.defineProperty(owner, name, { value(this: unknown, ...args: unknown[]) { counter.touched++; return original.apply(this, args) } })
    }
  }
  const touched = (page: Page) => page.evaluate(() => (window as unknown as { touched: number }).touched)

  test('切走后不碰词库，别的页面改了也不跟着读；回来就是最新', async ({ context }) => {
    const away = await context.newPage()
    await away.addInitScript(count)
    await away.goto('/#/library')
    await add(away, '予約', '预约')
    await away.goto('/#/library')
    await expect(away.locator('.entry-row')).toHaveCount(1)
    await show(away, 'hidden')
    const before = await touched(away)

    const front = await context.newPage()
    await add(front, '会計', '结账')
    await away.waitForTimeout(800)
    expect(await touched(away)).toBe(before)
    await expect(away.locator('.entry-row')).toHaveCount(1)

    await show(away, 'visible')
    await expect(away.locator('.entry-row')).toHaveCount(2)
    await add(away, '精算', '结算')
    await expect(front.getByRole('alert')).toHaveCount(0)
  })

  test('后台自动更新后重新加载：看不见时不读词库，回来直接显示词库', async ({ page }) => {
    await add(page, '予約', '预约')
    await page.addInitScript(count)
    await page.addInitScript(() => Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }))
    await page.goto('/?reloaded#/library')
    await page.waitForTimeout(2500)
    expect(await touched(page)).toBe(0)
    await expect(page.getByText('正在打开…')).toBeVisible()
    await show(page, 'visible')
    await expect(page.locator('.entry-row')).toHaveCount(1)
  })

  test('点了保存马上切走，写入照样完成', async ({ page }) => {
    await page.goto('/#/add?mode=manual')
    await page.getByLabel('日语 *').fill('予約')
    await page.getByLabel('中文意思').fill('预约')
    await page.getByRole('button', { name: '保存', exact: true }).click()
    await show(page, 'hidden')
    await page.waitForTimeout(300)
    await show(page, 'visible')
    await expect(page.getByText('已收录「予約」')).toBeVisible()
    await page.goto('/#/library')
    await expect(page.locator('.entry-row')).toHaveCount(1)
  })
})

for (const mode of ['readonly', 'readwrite'] as const) {
  test(`后台页面被系统冻结、占着词库（${mode}）：导入和切换界面几秒内自动恢复，冻住的页面回来后正常`, async ({ baseURL }) => {
    test.skip(process.platform === 'win32', '冻结进程要用 SIGSTOP')
    // 要用完整的 Chromium：后台标签页才真的看不见。
    const executablePath = process.env.KOTOBA_CHROMIUM
    const browser = await chromium.launch({ ...(executablePath ? { executablePath } : { channel: 'chromium' }), args: ['--headless=new', '--disable-features=SpareRendererForSitePerProcess'] })
    const system = await browser.newBrowserCDPSession()
    const renderers = async () => (await system.send('SystemInfo.getProcessInfo')).processInfo.filter(item => item.type === 'renderer').map(item => item.id)
    let frozen: number[] = []
    try {
      const context = await browser.newContext({ baseURL })
      const front = await context.newPage()
      await front.goto('/')
      await front.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
      await add(front, '予約', '预约')

      const known = await renderers()
      const back = await context.newPage()
      await back.goto('/#/library')
      await expect(back.locator('.entry-row')).toHaveCount(1)
      frozen = (await renderers()).filter(id => !known.includes(id))
      expect(frozen.length).toBeGreaterThan(0)
      await front.bringToFront()
      await back.evaluate(mode => new Promise<void>(resolve => {
        const request = indexedDB.open('kotoba-os')
        request.onsuccess = () => {
          const store = request.result.transaction(['scenes', 'entries', 'reviewLog', 'stories'], mode).objectStore('entries')
          const spin = () => { store.get('x').onsuccess = spin }
          spin()
          setTimeout(resolve, 50)
        }
      }), mode)
      for (const id of frozen) process.kill(id, 'SIGSTOP')

      const now = new Date().toISOString()
      const card = { due: now, stability: 0, difficulty: 0, elapsed_days: 0, scheduled_days: 0, learning_steps: 0, reps: 0, lapses: 0, state: 0, last_review: null }
      const entry = { id: 'imported', kind: 'word', text: '会計', reading: '', meaning: '结账', example: '', exampleMeaning: '', note: '', source: '', sceneIds: [], starred: false, card, due: now, createdAt: now, updatedAt: now }
      const backup = JSON.stringify({ format: 'kotoba-os', version: 2, exportedAt: now, scenes: [], entries: [entry], reviewLog: [], stories: [] })
      await front.goto('/#/settings')
      await front.locator('#backup input[type="file"]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(backup) })
      await front.getByRole('button', { name: '确认恢复' }).click({ timeout: 10_000 })
      await expect(front.getByText('恢复完成。词汇：新增 1 条。')).toBeVisible({ timeout: 10_000 })
      await front.goto('/#/review')
      await expect(front.getByRole('button', { name: '显示答案' })).toBeVisible()
      await expect(front.getByRole('alert')).toHaveCount(0)

      for (const id of frozen) try { process.kill(id, 'SIGCONT') } catch { /* 旧进程已经结束 */ }
      await expect(back.locator('.entry-row')).toHaveCount(2)
    } finally {
      for (const id of frozen) try { process.kill(id, 'SIGCONT') } catch { /* 旧进程已经结束 */ }
      await browser.close()
    }
  })
}
