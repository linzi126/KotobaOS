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

async function voice(page: Page) {
  await page.addInitScript(() => {
    const spoken: { text: string; rate: number }[] = []
    Object.assign(window, { spoken })
    Object.defineProperty(window.speechSynthesis, 'getVoices', { value: () => [{ name: 'JA', lang: 'ja-JP', localService: true }] })
    Object.defineProperty(window.speechSynthesis, 'speak', { value: (utterance: SpeechSynthesisUtterance) => {
      spoken.push({ text: utterance.text, rate: utterance.rate })
      setTimeout(() => utterance.onend?.(new Event('end') as SpeechSynthesisEvent), 20)
    } })
  })
  return () => page.evaluate(() => (window as unknown as { spoken: { text: string; rate: number }[] }).spoken)
}
const title = (page: Page) => page.locator('.dictation-title')

test('单词听写：一个词从听懂、会写到会用，答对进一步', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  const spoken = await voice(page)
  await add(page, '予約', 'よやく', '预约；预订', '四人で予約したいのですが。')
  await page.goto('/#/dictation')
  await page.getByRole('button', { name: '开始听写 1 个' }).click()

  // 第一步：听读音想意思。不露文字，不用打字，自己判断。
  await expect(title(page)).toHaveText('听读音，想一想中文意思')
  await expect.poll(async () => (await spoken()).at(-1)?.text).toBe('よやく')
  await expect(page.locator('main')).not.toContainText(/予約|よやく|预约/)
  await expect(page.locator('.dictation-input')).toHaveCount(0)
  await page.getByRole('button', { name: '看答案' }).click()
  await expect(page.locator('.answer .meaning')).toHaveText('预约；预订')
  await page.getByRole('button', { name: '想对了' }).click()
  await expect(page.getByRole('heading', { name: '听写完成：1 / 1 个一次答对' })).toBeVisible()

  // 第二步：看中文写日语。不自动播放，给出开头；听读音是提示；答完再放一遍。
  const before = (await spoken()).length
  await page.getByRole('button', { name: '再来一轮' }).click()
  await expect(title(page)).toHaveText('看中文，写日语')
  await expect(page.locator('.listen')).toContainText('预约；预订')
  await expect(page.locator('.hint')).toHaveText('3 个假名，「よ」开头')
  await expect(page.locator('main')).not.toContainText('予約')
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  expect((await spoken()).length).toBe(before)
  const field = page.locator('.dictation-input')
  await expect(field).toBeFocused()
  await field.fill('よやく')
  await field.press('Enter')
  await expect(page.getByText('写对了', { exact: true })).toBeVisible()
  await expect.poll(async () => (await spoken()).length).toBe(before + 1)
  await page.getByRole('button', { name: '下一个' }).click()

  // 第三步：例句填空。答错退回第二步。
  await page.getByRole('button', { name: '再来一轮' }).click()
  await expect(title(page)).toHaveText('填上空着的词')
  await expect(page.locator('.target.sentence')).toHaveText('四人でしたいのですが。')
  await expect(page.locator('.blank')).toHaveCount(1)
  await expect(page.locator('.listen')).toContainText('这个词的意思：预约；预订')
  await page.getByRole('button', { name: '提示', exact: true }).click()
  await expect(page.locator('.hint')).toContainText('「よ」开头')
  const heard = (await spoken()).length
  await page.getByRole('button', { name: '听读音' }).click()
  await expect.poll(async () => (await spoken()).length).toBe(heard + 1)
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  await field.fill('会議')
  await field.press('Enter')
  await expect(page.getByText('你写的是：会議')).toBeVisible()
  await expect(page.locator('.example mark')).toHaveText('予約')
  await page.getByRole('button', { name: '下一个' }).click()
  await expect(title(page)).toHaveText('填上空着的词')
  await field.fill('予約')
  await field.press('Enter')
  await page.getByRole('button', { name: '下一个' }).click()
  await expect(page.getByRole('heading', { name: '听写完成：0 / 1 个一次答对' })).toBeVisible()
  await page.getByRole('button', { name: '再练答错的 1 个' }).click()
  await expect(title(page)).toHaveText(/写日语/)
})

for (const [text, reading, wrong, right] of [['ともいえる', '', 'とも思える', 'とも言える'], ['公園', 'こうえん', '公いん', '公えん']] as const) test(`单词听写：${right} 和 ${text} 是同一个词，算写对`, async ({ page }) => {
  await voice(page)
  await add(page, text, reading, '意思')
  await page.goto('/#/dictation')
  await page.getByRole('button', { name: '开始听写 1 个' }).click()
  await page.getByRole('button', { name: '看答案' }).click()
  await page.getByRole('button', { name: '想对了' }).click()
  await page.getByRole('button', { name: '再来一轮' }).click()
  const field = page.locator('.dictation-input')
  await field.fill(wrong)
  await field.press('Enter')
  await expect(page.getByText('你写的是：' + wrong)).toBeVisible()
  await page.getByRole('button', { name: '下一个' }).click()
  await field.fill(right)
  await field.press('Enter')
  await expect(page.getByText('写对了', { exact: true })).toBeVisible()
  await expect(page.locator('.answer .target')).toContainText(text)
})

test('单词听写：指出错在哪里，答错的再出一次并排进复习，可以只练答错的', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  const spoken = await voice(page)
  await add(page, '切手', 'きって', '邮票')
  await add(page, '予約', 'よやく', '预约')

  // 先把两个词学过一遍，答对的词排到以后，用来确认答错会提前复习。
  await page.goto('/#/review')
  for (let index = 0; index < 2; index++) {
    await page.getByRole('button', { name: /看答案|显示答案/ }).click()
    await page.getByRole('button', { name: /简单/ }).click()
  }
  await expect(page.getByRole('button', { name: /简单/ })).toHaveCount(0)

  await page.getByRole('navigation', { name: '练习方式' }).getByRole('link', { name: '听写' }).click()
  await page.getByRole('button', { name: '开始听写 2 个' }).click()
  const field = page.locator('.dictation-input')

  // 熟悉的词直接从写开始，看中文和听读音错开。予約写对，切手写错促音。
  const kinds: string[] = []
  for (let index = 0; index < 2; index++) {
    const kind = (await title(page).innerText())
    kinds.push(kind)
    let isStamp: boolean
    if (kind === '听读音，写日语') {
      await expect.poll(async () => (await spoken()).at(-1)!.text).toMatch(/きって|よやく/)
      await page.waitForTimeout(100)
      isStamp = (await spoken()).at(-1)!.text === 'きって'
      await expect(page.locator('main')).not.toContainText(/切手|予約/)
      await page.getByRole('button', { name: '慢速' }).click()
      await expect.poll(async () => (await spoken()).at(-1)!.rate).toBeLessThan(0.7)
      await page.getByRole('button', { name: '提示', exact: true }).click()
      await expect(page.locator('.hint')).toHaveText(isStamp ? '邮票' : '预约')
    } else isStamp = (await page.locator('.listen').innerText()).includes('邮票')
    await field.fill(isStamp ? 'きて' : '予約')
    await field.press('Enter')
    if (isStamp) {
      await expect(page.getByText('你写的是：きて')).toBeVisible()
      await expect(page.getByText('注意促音「っ」')).toBeVisible()
      await expect(page.locator('.dictation-diff .off')).toHaveText('っ')
    } else await expect(page.getByText('写对了', { exact: true })).toBeVisible()
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
    await page.getByRole('button', { name: '下一个' }).click()
  }
  expect(kinds.sort()).toEqual(['听读音，写日语', '看中文，写日语'].sort())

  // 写错的再出现一次；写在纸上时自己对答案。
  await page.getByRole('button', { name: '写在纸上了，看答案' }).click()
  await expect(page.locator('.answer .target')).toContainText('切手')
  await page.getByRole('button', { name: '写对了' }).click()
  await expect(page.getByRole('heading', { name: '听写完成：1 / 2 个一次答对' })).toBeVisible()
  await expect(page.locator('.missed-list li')).toHaveCount(1)

  // 只练答错的：退回第一步。
  await page.getByRole('button', { name: '再练答错的 1 个' }).click()
  await expect(title(page)).toHaveText('听读音，想一想中文意思')
  await page.getByRole('button', { name: '看答案' }).click()
  await page.getByRole('button', { name: '想对了' }).click()
  await expect(page.getByRole('heading', { name: '听写完成：1 / 1 个一次答对' })).toBeVisible()

  // 答错的词今天就能复习到，答对的不会。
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
