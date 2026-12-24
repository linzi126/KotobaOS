import { expect, test, type Page } from '@playwright/test'

test.use({ serviceWorkers: 'block' })

const input = (page: Page) => page.getByLabel(/输入日语/)
const cards = (page: Page) => page.locator('article.draft').evaluateAll(list => list.map(card => card.getAttribute('aria-label')!.replace('待确认：', '')))
const saved = async (page: Page) => {
  await page.goto('/#/library')
  await expect(page.locator('.entry-row').first()).toBeVisible()
  return (await page.locator('.entry-text').allInnerTexts()).sort()
}
/** 让词典文件慢一点，每次慢的程度不同，整理的先后就会错开。 */
async function slowDictionary(page: Page, step: number) {
  let count = 0
  await page.route(/\/(jlpt|lookup)\//, async route => {
    await new Promise(resolve => setTimeout(resolve, step * (1 + count++ % 4)))
    await route.continue().catch(() => undefined)
  })
}
async function organize(page: Page, text: string) {
  await input(page).fill(text)
  await page.getByRole('button', { name: '整理', exact: true }).click()
}

test('整理途中确认前面的卡片，后面整理好的不重复', async ({ page }) => {
  await page.goto('/#/add')
  await organize(page, '会計')
  await expect(page.locator('article.draft')).toHaveCount(1)
  await slowDictionary(page, 400)
  await organize(page, '電車\n予約\n病院\n遅刻\n薬局')
  await expect.poll(async () => (await cards(page)).length).toBeGreaterThan(1)
  await page.getByRole('article', { name: '待确认：会計' }).getByRole('button', { name: '确认收录' }).click()
  await expect(page.getByRole('button', { name: '整理', exact: true })).toBeVisible({ timeout: 15_000 })
  expect(await cards(page)).toEqual(['電車', '予約', '病院', '遅刻', '薬局'])
  await page.getByRole('button', { name: '全部确认' }).click()
  await expect(page.locator('article.draft')).toHaveCount(0)
  expect(await saved(page)).toEqual(['会計', '電車', '予約', '病院', '遅刻', '薬局'].sort())
})

test('整理到一半去别的页面，回来全都整理好了，不重复', async ({ page }) => {
  await page.goto('/#/add')
  await slowDictionary(page, 400)
  await organize(page, '電車\n予約\n病院\n遅刻')
  await expect(page.locator('article.draft').first()).toBeVisible({ timeout: 10_000 })
  await page.getByRole('link', { name: '词库' }).first().click()
  await expect(page.getByRole('heading', { name: '词库' })).toBeVisible()
  await page.getByRole('link', { name: '收录新表达' }).click()
  await expect(page.locator('article.draft')).toHaveCount(4, { timeout: 15_000 })
  expect(await cards(page)).toEqual(['電車', '予約', '病院', '遅刻'])
  await expect(input(page)).toHaveValue('')
})

test('整理到一半刷新，没整理完的留在输入框，接着整理不重复', async ({ page }) => {
  await page.goto('/#/add')
  // 第一个词的词典已经读过，后面的一直没有回应：刷新时一定还有没整理完的。
  await organize(page, '薬局')
  await page.getByRole('article', { name: '待确认：薬局' }).getByRole('button', { name: '跳过' }).click()
  await expect(page.locator('article.draft')).toHaveCount(0)
  await page.route(/\/(jlpt|lookup)\//, () => undefined)
  await organize(page, '薬局\n会社\n学校\n銀行\n空港')
  await expect(page.locator('article.draft')).toHaveCount(1)
  await page.reload()
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await expect(input(page)).not.toHaveValue('')
  await expect(input(page)).not.toHaveValue(/薬局/)
  await page.getByRole('button', { name: '整理', exact: true }).click()
  await expect(page.locator('article.draft')).toHaveCount(5, { timeout: 15_000 })
  await expect(input(page)).toHaveValue('')
  expect(new Set(await cards(page)).size).toBe(5)
})

test('同一个词再整理一次会说明；旧版留下的重复卡片打开时清掉；已收录的确认后合并', async ({ page }) => {
  await page.goto('/#/add')
  await organize(page, '予約')
  await expect(page.locator('article.draft')).toHaveCount(1)
  await organize(page, '予約\n電車')
  await expect(page.getByText('「予約」已经在待确认里')).toBeVisible()
  expect(await cards(page)).toEqual(['予約', '電車'])

  await page.evaluate(() => {
    const list = JSON.parse(localStorage.getItem('kotoba-quick-drafts')!)
    localStorage.setItem('kotoba-quick-drafts', JSON.stringify([list[0], ...list]))
  })
  await page.reload()
  await expect(page.locator('article.draft')).toHaveCount(2)
  await page.getByRole('button', { name: '全部确认' }).click()
  await expect(page.locator('article.draft')).toHaveCount(0)
  await organize(page, '予約')
  await expect(page.getByText('词库里已有「予約」')).toBeVisible()
  await page.getByRole('button', { name: '合并', exact: true }).click()
  await expect(page.getByText('（合并到已有表达）')).toBeVisible()
  expect(await saved(page)).toEqual(['予約', '電車'].sort())
})

test('词典没有回应时不会一直停在「正在整理」', async ({ page }) => {
  await page.goto('/#/add')
  await page.route(/\/(jlpt|lookup|dictionary|morphology)\//, () => undefined)
  await organize(page, '遅刻\n予約')
  await expect(input(page)).toBeDisabled()
  await expect(page.locator('article.draft')).toHaveCount(2, { timeout: 12_000 })
  await expect(page.getByText('词典没有及时回应').first()).toBeVisible()
  await expect(input(page)).toBeEnabled()
})
