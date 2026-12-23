import { expect, test, type Page } from '@playwright/test'

async function seed(page: Page, words: [string, string][]) {
  await page.goto('/#/library')
  await expect(page.getByText('词库还是空的')).toBeVisible()
  await page.evaluate(words => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('kotoba-os')
    request.onsuccess = () => {
      const transaction = request.result.transaction(['entries'], 'readwrite')
      words.forEach(([text, reading], index) => {
        const at = new Date(Date.UTC(2026, 0, 1) - index * 1000).toISOString()
        transaction.objectStore('entries').put({
          id: 'e' + index, kind: 'word', text, reading, meaning: '意思' + index, example: '', exampleMeaning: '', note: '', source: '', sceneIds: [], starred: false,
          card: { due: at, last_review: null, stability: 0, difficulty: 0, scheduled_days: 0, learning_steps: 0, reps: 0, lapses: 0, state: 0 }, due: at, createdAt: at, updatedAt: at,
        })
      })
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error)
    }
  }), words)
  await page.reload()
  await expect(page.locator('.entry-row').first()).toBeVisible()
}
/** 每一段的标题贴在屏幕顶部时，就是定位到了这一段。 */
const top = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-kana]')].find(item => {
  const box = item.getBoundingClientRect()
  return box.top <= 2 && box.bottom > 2
})?.dataset.kana)

const starts = [...'あいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわ']

test('五十音索引：手指点一下就分段并跳到这一行，滑动细分到假名，看完单词回到原位，可以回到原来的顺序', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true })
  const page = await context.newPage()
  await seed(page, Array.from({ length: 900 }, (_, index) => [`単語${index}`, starts[(index * 7) % starts.length] + 'んご' + String(index).padStart(3, '0')] as [string, string]))
  const bar = page.getByRole('navigation', { name: '五十音索引' })
  await expect(bar).toBeInViewport({ ratio: 1 })
  await expect(page.locator('.kana-book')).toHaveCount(0)

  await bar.getByRole('button', { name: '跳到ま行' }).tap()
  await expect.poll(() => top(page)).toBe('ま')
  await expect(page.locator('[data-kana="ま"] .entry-row').first()).toBeInViewport()
  await expect(bar.getByRole('button', { name: '跳到ま行' })).toHaveAttribute('aria-current', 'true')
  // 只画附近的，词库大时不卡。
  expect(await page.locator('.entry-row').count()).toBeLessThan(300)

  // 按住滑动：从 か 行滑进 さ 行，经过 き、く、け、こ，页面不跟着手指滚动。
  const box = (await bar.boundingBox())!
  const touch = await context.newCDPSession(page)
  const row = box.height / 11
  const point = (offset: number) => [{ x: box.x + box.width / 2, y: box.y + row * offset }]
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(1.1) })
  await expect(page.locator('.kana-bubble')).toHaveText('か')
  for (const [offset, kana] of [[1.3, 'き'], [1.5, 'く'], [1.7, 'け'], [1.9, 'こ'], [2.1, 'さ'], [1.5, 'く']] as const) {
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(offset) })
    await expect(page.locator('.kana-bubble')).toHaveText(kana)
    await expect.poll(() => top(page)).toBe(kana)
  }
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect(page.locator('.kana-bubble')).toHaveCount(0)
  await expect.poll(() => top(page)).toBe('く')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)

  // 往上滑过还没画出来的部分，内容不跳动。
  const words = page.locator('[data-kana="く"] .entry-row')
  await expect(words.first()).toBeInViewport()
  const before = (await words.first().boundingBox())!.y
  await page.mouse.wheel(0, -200)
  await expect.poll(async () => Math.round((await words.first().boundingBox())!.y - before)).toBe(200)

  // 看完单词返回，还在原来的地方。
  await words.first().getByRole('link').click()
  await expect(page).toHaveURL(/#\/entry\//)
  await page.goBack()
  await expect(words.first()).toBeInViewport()

  await page.evaluate(() => window.scrollTo(0, 0))
  await page.getByRole('button', { name: '回到最近收录' }).click()
  await expect(page.locator('.kana-book')).toHaveCount(0)
  await expect(page.locator('.entry-row').first()).toContainText('単語0')
  await context.close()
})

test('五十音索引：键盘可用；没有词的行跳到最近的；搜索后只在结果里定位；一段都不剩时不显示', async ({ page }) => {
  await seed(page, [['会計', 'かいけい'], ['学校', 'がっこう'], ['ビール', ''], ['予約', '']])
  const bar = page.getByRole('navigation', { name: '五十音索引' })
  await bar.getByRole('button', { name: '跳到さ行' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('.kana-book h2')).toHaveText(['か', 'ひ', '其他（没有读音、字母和数字）'])
  await expect(page.locator('[data-kana="か"] .entry-row')).toHaveCount(2)
  await expect(page.locator('[data-kana="#"]')).toContainText('予約')
  await page.getByRole('searchbox', { name: '搜索' }).fill('かい')
  await expect(page.locator('.entry-row')).toHaveCount(1)
  await expect(bar).toHaveCount(0)
})
