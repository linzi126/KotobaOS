import { expect, test, type Page } from '@playwright/test'

async function add(page: Page, text: string, reading: string, meaning: string) {
  await page.goto('/#/add?mode=manual')
  await page.getByLabel('日语 *').fill(text)
  await page.getByLabel('读音').fill(reading)
  await page.getByLabel('中文意思').fill(meaning)
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByText('已收录「' + text + '」')).toBeVisible()
}

test('单词听写：听音写词，指出错在哪里，写错的再听一次并排进复习，可以只练听错的', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await page.addInitScript(() => {
    const spoken: { text: string; rate: number }[] = []
    Object.assign(window, { spoken })
    Object.defineProperty(window.speechSynthesis, 'getVoices', { value: () => [{ name: 'JA', lang: 'ja-JP', localService: true }] })
    Object.defineProperty(window.speechSynthesis, 'speak', { value: (utterance: SpeechSynthesisUtterance) => {
      spoken.push({ text: utterance.text, rate: utterance.rate })
      setTimeout(() => utterance.onend?.(new Event('end') as SpeechSynthesisEvent), 20)
    } })
  })
  const spoken = () => page.evaluate(() => (window as unknown as { spoken: { text: string; rate: number }[] }).spoken)
  const words: Record<string, string> = { きって: '切手', よやく: '予約' }
  await add(page, '切手', 'きって', '邮票')
  await add(page, '予約', 'よやく', '预约')

  // 先把两个词学过一遍，答对的词排到以后，用来确认写错会提前复习。
  await page.goto('/#/review')
  for (let index = 0; index < 2; index++) {
    await page.getByRole('button', { name: /看答案|显示答案/ }).click()
    await page.getByRole('button', { name: /简单/ }).click()
  }
  await expect(page.getByRole('button', { name: /简单/ })).toHaveCount(0)

  await page.getByRole('navigation', { name: '练习方式' }).getByRole('link', { name: '听写' }).click()
  await page.getByRole('button', { name: '开始听写 2 个' }).click()
  const field = page.getByLabel('写下听到的单词')
  const heard = async (count: number) => {
    await expect.poll(async () => (await spoken()).length).toBeGreaterThanOrEqual(count)
    return (await spoken()).at(-1)!.text
  }

  // 自动播放，念的是读音；核对前不露答案；可以慢速和提示。
  const first = await heard(1)
  expect(Object.keys(words)).toContain(first)
  await expect(page.locator('main')).not.toContainText(words[first]!)
  await page.getByRole('button', { name: '慢速' }).click()
  await expect.poll(async () => (await spoken()).at(-1)!.rate).toBeLessThan(0.7)
  await page.getByRole('button', { name: '提示', exact: true }).click()
  await expect(page.locator('.hint')).toContainText(first === 'きって' ? '邮票' : '预约')

  // 每个词：切手写错促音，予約写对。
  for (let index = 0; index < 2; index++) {
    const isStamp = await page.evaluate(() => (window as unknown as { spoken: { text: string }[] }).spoken.at(-1)!.text) === 'きって'
    await field.fill(isStamp ? 'きて' : '予約')
    const before = (await spoken()).length
    await field.press('Enter')
    if (isStamp) {
      await expect(page.getByText('你写的是：きて')).toBeVisible()
      await expect(page.getByText('注意促音「っ」')).toBeVisible()
      await expect(page.locator('.dictation-diff .off')).toHaveText('っ')
    } else await expect(page.getByText('写对了', { exact: true })).toBeVisible()
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
    await page.getByRole('button', { name: '下一个' }).click()
    await expect.poll(async () => (await spoken()).length).toBeGreaterThan(before + (isStamp ? 1 : 0))
  }

  // 写错的再出现一次；写在纸上时自己对答案。
  expect((await spoken()).at(-1)!.text).toBe('きって')
  await page.getByRole('button', { name: '写在纸上了，看答案' }).click()
  await page.getByRole('button', { name: '写对了' }).click()
  await expect(page.getByRole('heading', { name: '听写完成：1 / 2 个一次写对' })).toBeVisible()
  await expect(page.locator('.missed-list li')).toHaveCount(1)
  await page.getByRole('button', { name: '再练听错的 1 个' }).click()
  await field.fill('キッテ')
  await field.press('Enter')
  await page.getByRole('button', { name: '下一个' }).click()
  await expect(page.getByRole('heading', { name: '听写完成：1 / 1 个一次写对' })).toBeVisible()

  // 写错的词今天就能复习到，写对的不会。
  await page.getByRole('link', { name: '去复习' }).click()
  await expect(page.locator('.review-card')).toContainText('邮票')
})

test('单词听写：没有单词、朗读关闭、放不出声音时都有说明；可以从场景进入', async ({ page }) => {
  await page.goto('/#/dictation')
  await expect(page.getByRole('heading', { name: '还没有可以听写的单词' })).toBeVisible()
  await page.addInitScript(() => Object.defineProperty(window.speechSynthesis, 'getVoices', { value: () => [] }))
  await page.route('https://translate.google.com/**', route => route.abort())
  await page.goto('/#/add?mode=manual')
  await page.reload()
  await page.getByLabel('日语 *').fill('メニュー')
  await page.getByRole('button', { name: '餐厅' }).first().click()
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByText('已收录「メニュー」')).toBeVisible()
  await page.goto('/')
  await page.getByRole('link', { name: /餐厅/ }).click()
  await page.getByRole('link', { name: '单词听写' }).click()
  await expect(page.getByRole('heading', { name: '听写 · 餐厅' })).toBeVisible()
  await page.getByRole('button', { name: '开始听写 1 个' }).click()
  await expect(page.getByRole('alert')).toContainText('Google 在线朗读加载失败')
  await page.getByRole('button', { name: '跳过这个' }).click()
  await expect(page.getByRole('heading', { name: '这一轮都跳过了' })).toBeVisible()

  await page.goto('/#/settings')
  await page.locator('section[aria-labelledby="speech-title"] select').selectOption('off')
  await page.goto('/#/dictation')
  await page.getByRole('button', { name: '打开朗读' }).click()
  await expect(page.getByRole('button', { name: '开始听写 1 个' })).toBeVisible()
})
