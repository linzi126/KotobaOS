import { expect, test } from '@playwright/test'

test.use({ serviceWorkers: 'block' })

test('手机数据库没有响应时不白屏：界面照样出来，并说明怎么办', async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('fixed')) return
    Object.defineProperty(IDBFactory.prototype, 'open', { value: () => new EventTarget() })
  })
  await page.goto('/')
  await expect(page.getByRole('navigation', { name: '主导航' })).toBeVisible({ timeout: 6000 })
  const notice = page.getByRole('alert').filter({ hasText: '词库暂时没有回应' })
  await expect(notice).toBeVisible({ timeout: 10_000 })
  await expect(notice).toContainText('不要清除网站数据')
  await page.evaluate(() => sessionStorage.setItem('fixed', '1'))
  await notice.getByRole('button', { name: '重新打开' }).click()
  await expect(page.getByRole('link', { name: /餐厅/ })).toBeVisible()
  await page.waitForTimeout(6500)
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('主程序没下载成功时不白屏：自动重试一次，还不行就说明并可以重新打开', async ({ page }) => {
  let blocked = true
  let tries = 0
  await page.route(/\/assets\/index-[^/]+\.js$/, route => {
    tries++
    return blocked ? route.abort() : route.continue()
  })
  await page.goto('/')
  await expect(page.getByText('应用没有加载成功')).toBeVisible({ timeout: 8000 })
  expect(tries).toBe(2)
  blocked = false
  await page.getByRole('button', { name: '重新打开' }).click()
  await expect(page.getByRole('heading', { name: '今天' })).toBeVisible()
  await expect(page.getByText('应用没有加载成功')).toHaveCount(0)
})

test('下载慢时先显示正在打开，而不是空白', async ({ page }) => {
  let release: () => void = () => undefined
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route(/\/assets\/index-[^/]+\.js$/, async route => { await gate; await route.continue() })
  await page.goto('/', { waitUntil: 'commit' })
  await expect(page.getByText('正在打开…')).toBeVisible()
  release()
  await expect(page.getByRole('heading', { name: '今天' })).toBeVisible()
  await expect(page.getByText('正在打开…')).toHaveCount(0)
})

test('打开得慢时，设置页读到存好的每日新词数后跟着更新', async ({ page, context }) => {
  await page.goto('/#/settings')
  const daily = page.getByLabel('每天最多学新表达')
  await daily.fill('3')
  await daily.blur()
  await page.waitForTimeout(500)
  // 另一个页面占住词库 4 秒，界面（最多等 2 秒）会先出来。
  const holder = await context.newPage()
  await holder.goto('/manifest.webmanifest')
  await holder.evaluate(() => new Promise<void>(resolve => {
    const request = indexedDB.open('kotoba-os')
    request.onsuccess = () => {
      const store = request.result.transaction(['settings'], 'readwrite').objectStore('settings')
      const end = Date.now() + 4000
      const spin = () => { if (Date.now() < end) store.get('x').onsuccess = spin }
      spin()
      resolve()
    }
  }))
  await page.reload()
  await expect(daily).toHaveValue('10')
  await expect(daily).toHaveValue('3', { timeout: 8000 })
})

for (const mode of ['readonly', 'readwrite'] as const) {
  test(`另一个页面占着数据库（${mode}）：新页面和刷新后都不白屏，放开后自动恢复`, async ({ page, context }) => {
    await page.goto('/')
    await expect(page.getByRole('link', { name: /餐厅/ })).toBeVisible()
    await page.evaluate(mode => new Promise<void>(resolve => {
      const request = indexedDB.open('kotoba-os')
      request.onsuccess = () => {
        const store = request.result.transaction([...request.result.objectStoreNames], mode).objectStore('settings')
        Object.assign(window, { hold: true })
        const spin = () => { if ((window as unknown as { hold: boolean }).hold) store.get('x').onsuccess = spin }
        spin()
        resolve()
      }
    }), mode)
    const other = await context.newPage()
    for (const open of [() => other.goto('/'), () => other.reload()]) {
      await open()
      await expect(other.getByRole('heading', { name: '今天' })).toBeVisible({ timeout: 4000 })
      // 只是别人在读时，照常显示词库；别人在写时要等，等的时候有说明。
      if (mode === 'readonly') await expect(other.getByRole('link', { name: /餐厅/ })).toBeVisible()
      else await expect(other.getByRole('alert')).toContainText('词库暂时没有回应', { timeout: 9000 })
    }
    await page.evaluate(() => { Object.assign(window, { hold: false }) })
    await expect(other.getByRole('link', { name: /餐厅/ })).toBeVisible()
    await expect(other.getByRole('alert')).toHaveCount(0)
  })
}
