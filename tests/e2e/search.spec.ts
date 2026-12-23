import { expect, test, type Page } from '@playwright/test'

async function add(page: Page, text: string, reading: string, meaning: string, example = '') {
  await page.goto('/#/add?mode=manual')
  await page.getByLabel('日语 *').fill(text)
  await page.getByLabel('读音').fill(reading)
  await page.getByLabel('中文意思').fill(meaning)
  if (example) {
    await page.getByText('原句、备注和来源').click()
    await page.getByLabel('遇到时的原句 / 例句').fill(example)
  }
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByText('已收录「' + text + '」')).toBeVisible()
}

test('搜索：首页用罗马音和变形直接找到，最近看过和搜过的点一下就到，返回时结果还在', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto('/')
  await expect(page.getByRole('link', { name: '收录第一条表达' })).toBeVisible()
  await expect(page.getByLabel('搜索', { exact: true })).toHaveCount(0)
  await add(page, '食べる', 'たべる', '吃')
  await add(page, '会計', 'かいけい', '结账')
  await add(page, '会議', 'かいぎ', '会议', '会計の後で会議があります。')
  await page.goto('/#/')
  const search = page.getByLabel('搜索', { exact: true })
  const rows = page.locator('.entry-row')
  await search.click()
  await expect(page.getByRole('group', { name: '最近的搜索' })).toHaveCount(0)

  await search.fill('tabemashita')
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('食べる')
  await search.fill('kaikei')
  await expect(rows).toHaveCount(1)
  await search.fill('会計')
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toContainText('结账')
  await expect(page.getByRole('heading', { name: '例句或备注里提到' })).toBeVisible()
  await expect(page.getByRole('heading', { name: '场景', exact: true })).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)

  // 点开、返回，结果还在；点导航回首页则恢复原样。
  await rows.first().getByRole('link').click()
  await expect(page).toHaveURL(/#\/entry\//)
  await page.goBack()
  await expect(search).toHaveValue('会計')
  await expect(rows).toHaveCount(2)
  await page.waitForTimeout(400)
  await rows.first().getByRole('link').click()
  await page.goBack()
  await expect(search).toHaveValue('会計')
  await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '场景' }).click()
  await expect(search).toHaveValue('')
  await expect(page.getByRole('heading', { name: '场景', exact: true })).toBeVisible()

  // 最近搜过、最近看过。
  const recent = page.getByRole('group', { name: '最近的搜索' })
  await search.click()
  await recent.getByRole('button', { name: '会計' }).click()
  await expect(rows).toHaveCount(2)
  await search.fill('')
  await recent.getByRole('link', { name: '会計' }).click()
  await expect(page).toHaveURL(/#\/entry\//)
  await page.goto('/#/library')
  await search.click()
  await expect(recent).toBeVisible()
  await recent.getByRole('button', { name: '清除记录' }).click()
  await expect(recent).toHaveCount(0)

  // 刚打完就按返回键：不会改到别的页面的地址。
  await search.fill('kai')
  await page.goBack()
  await expect(page).toHaveURL(/#\/entry\/[^?]+$/)
  await page.goForward()

  // 没收录的可以直接去收录。
  await search.fill('予約')
  await expect(page.getByText('词库里没有「予約」')).toBeVisible()
  await page.getByRole('link', { name: '收录它' }).click()
  await expect(page.getByLabel(/输入日语/)).toHaveValue('予約')
})

test('搜索：日语输入法还没确认时就出结果，按回车确认候选字不会收起键盘', async ({ page }) => {
  await add(page, '会計', 'かいけい', '结账')
  await add(page, '食べる', 'たべる', '吃')
  await page.goto('/#/library')
  const search = page.getByLabel('搜索', { exact: true })
  await search.click()
  const ime = await page.context().newCDPSession(page)
  await ime.send('Input.imeSetComposition', { text: 'かいk', selectionStart: 3, selectionEnd: 3 })
  await expect(page.locator('.entry-row')).toHaveCount(1)
  await expect(page.locator('.entry-row')).toContainText('会計')
  await search.evaluate(element => element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true })))
  await expect(search).toBeFocused()
  await ime.send('Input.insertText', { text: '会計' })
  await expect(search).toHaveValue('会計')
  await expect(page.locator('.entry-row')).toHaveCount(1)
})
