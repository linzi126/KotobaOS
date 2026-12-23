import { expect, test, type Page } from '@playwright/test'

type Spoken = { spoken: string[]; broken?: boolean }
async function voices(page: Page, langs: string[]) {
  await page.addInitScript(langs => {
    const state = window as unknown as Spoken
    state.spoken = []
    const list = langs.map(lang => ({ name: lang, lang, localService: true, default: false, voiceURI: lang }))
    Object.defineProperty(window.speechSynthesis, 'getVoices', { value: () => list })
    Object.defineProperty(window.speechSynthesis, 'speak', {
      value: (utterance: SpeechSynthesisUtterance) => {
        state.spoken.push(utterance.text)
        setTimeout(() => state.broken ? utterance.onerror?.({ error: 'audio-busy' } as SpeechSynthesisErrorEvent) : utterance.onend?.(new Event('end') as SpeechSynthesisEvent), 150)
      },
    })
  }, langs)
}
const spoken = (page: Page) => page.evaluate(() => (window as unknown as Spoken).spoken)
async function add(page: Page, text: string, reading: string, meaning: string) {
  await page.goto('/#/add?mode=manual')
  await page.getByLabel('日语 *').fill(text)
  await page.getByLabel('读音').fill(reading)
  await page.getByLabel('中文意思').fill(meaning)
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByText('已收录「' + text + '」')).toBeVisible()
}
async function three(page: Page) {
  await add(page, '予約', 'よやく', '预约')
  await add(page, '会議', 'かいぎ', '会议')
  await add(page, '会計', 'かいけい', '结账')
  await page.goto('/#/library')
  await expect(page.locator('.entry-row')).toHaveCount(3)
}

test('词库：隐藏中文后点一下只看一条，刷新后仍然隐藏，可以再显示', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await three(page)
  await expect(page.getByText('结账')).toBeVisible()
  await page.getByRole('button', { name: '隐藏中文' }).click()
  await expect(page.getByText('结账')).toHaveCount(0)
  const masks = page.getByRole('button', { name: '看中文意思' })
  await expect(masks).toHaveCount(3)
  await masks.first().click()
  await expect(page.getByText('结账')).toBeVisible()
  await expect(page.getByText('会议')).toHaveCount(0)
  await expect(page).toHaveURL(/#\/library/)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)

  await page.reload()
  await expect(masks).toHaveCount(3)
  await page.getByLabel('搜索', { exact: true }).fill('会議')
  await expect(masks).toHaveCount(1)
  await page.getByLabel('搜索', { exact: true }).fill('')
  await page.getByRole('button', { name: '显示中文' }).click()
  await expect(page.getByText('结账')).toBeVisible()
})

test('连续朗读：先念日语，停一会儿再显示中文，再念一遍，自动到下一张，听完可以只听没记住的', async ({ page }) => {
  await voices(page, ['ja-JP', 'zh-CN'])
  await page.addInitScript(() => localStorage.setItem('kotoba-listen-options', JSON.stringify({ gap: 2, readMeaning: true })))
  await three(page)
  await page.getByRole('button', { name: '连续朗读' }).click()
  const card = page.getByLabel('单词卡片')
  await expect(card).toContainText('会計')
  await expect(card.getByRole('button', { name: '想一想意思…' })).toBeVisible()
  await expect(card).not.toContainText('结账')
  await expect(card).toContainText('结账')
  await expect(card).toContainText('会議', { timeout: 8000 })
  await expect(card).not.toContainText('会议')
  expect((await spoken(page)).slice(0, 3)).toEqual(['会計', '结账', '会計'].map((text, index) => index === 1 ? text : expect.stringMatching(/会計|かいけい/u)))

  // 没记住：马上看到意思；暂停后不再往下走。
  await page.getByRole('button', { name: '没记住' }).click()
  await expect(card).toContainText('会议')
  await page.getByRole('button', { name: '暂停' }).click()
  const count = (await spoken(page)).length
  await page.waitForTimeout(2500)
  expect((await spoken(page)).length).toBe(count)
  await expect(card).toContainText('会議')

  // 暂停时翻卡只念一遍，不自动往下。
  await page.getByRole('button', { name: '下一个' }).click()
  await expect(card).toContainText('予約')
  await expect.poll(async () => (await spoken(page)).length).toBe(count + 1)
  await page.getByRole('button', { name: '下一个' }).click()
  await expect(page.getByRole('heading', { name: '听完了 3 个' })).toBeVisible()
  const before = (await spoken(page)).length
  await page.getByRole('button', { name: '再听没记住的 1 个' }).click()
  await expect.poll(async () => (await spoken(page)).length).toBeGreaterThan(before)
  expect((await spoken(page))[before]).toMatch(/会議|かいぎ/u)
  await expect(card).toContainText('会議')
  await expect(page.getByText('1 / 1')).toBeVisible()
})

test('连续朗读：按筛选后的列表播放，下次从上次的地方继续，离开就停', async ({ page }) => {
  await voices(page, ['ja-JP'])
  await three(page)
  await page.getByLabel('搜索', { exact: true }).fill('かい')
  await expect(page.locator('.entry-row')).toHaveCount(2)
  await page.getByRole('button', { name: '连续朗读' }).click()
  await expect(page.getByText('1 / 2')).toBeVisible()
  const card = page.getByLabel('单词卡片')
  await page.getByRole('radio', { name: '一直显示' }).click()
  await page.getByRole('button', { name: '下一个' }).click()
  await expect(page.getByText('2 / 2')).toBeVisible()
  const text = await card.locator('.target').innerText()
  await page.reload()
  await expect(page.getByText('2 / 2')).toBeVisible()
  await expect(card.locator('.target')).toHaveText(text)
  await expect(page.getByText('接着上次的地方')).toBeVisible()
  await page.getByRole('button', { name: '从头开始' }).click()
  await expect(page.getByText('1 / 2')).toBeVisible()

  await page.goBack()
  await expect(page.locator('.entry-row')).toHaveCount(2)
  await page.waitForTimeout(400)
  const count = (await spoken(page)).length
  await page.waitForTimeout(3500)
  expect((await spoken(page)).length).toBe(count)
})

test('连续朗读：念不了中文时说明原因并继续；朗读失败时停在这一张，可以重试', async ({ page }) => {
  await page.route('https://translate.google.com/**', route => route.abort())
  await voices(page, ['ja-JP'])
  await page.addInitScript(() => localStorage.setItem('kotoba-listen-options', JSON.stringify({ gap: 2, readMeaning: true })))
  await three(page)
  await page.getByRole('button', { name: '连续朗读' }).click()
  await expect(page.getByText('这台手机念不了中文，先只念日语。')).toBeVisible({ timeout: 8000 })
  await expect(page.getByText('2 / 3')).toBeVisible({ timeout: 8000 })
  await expect(page.getByLabel('也念中文')).not.toBeChecked()

  await page.evaluate(() => { (window as unknown as Spoken).broken = true })
  await page.getByRole('button', { name: '上一个' }).click()
  const alert = page.getByRole('alert')
  await expect(alert).toContainText('系统语音播放失败')
  await expect(page.getByText('1 / 3')).toBeVisible()
  await expect(page.getByRole('button', { name: '播放', exact: true })).toBeVisible()
  await page.evaluate(() => { (window as unknown as Spoken).broken = false })
  await alert.getByRole('button', { name: '重试' }).click()
  await expect(alert).toHaveCount(0)
  await expect(page.getByText('2 / 3')).toBeVisible({ timeout: 8000 })
})

test('连续朗读：手机没有日语语音时，在线朗读也能一张接一张放完', async ({ page }) => {
  // 0.2 秒的无声录音。
  const wav = Buffer.alloc(44 + 1600, 128)
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + 1600, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(8000, 28); wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34); wav.write('data', 36); wav.writeUInt32LE(1600, 40)
  const requests: string[] = []
  await page.route('https://translate.google.com/**', route => {
    const query = new URL(route.request().url()).searchParams
    requests.push(query.get('tl') + ' ' + query.get('q'))
    return route.fulfill({ contentType: 'audio/wav', body: wav })
  })
  await voices(page, [])
  await page.addInitScript(() => localStorage.setItem('kotoba-listen-options', JSON.stringify({ gap: 2, readMeaning: true })))
  await add(page, '会議', 'かいぎ', '会议')
  await add(page, '会計', 'かいけい', '结账')
  await page.goto('/#/library')
  await page.getByRole('button', { name: '连续朗读' }).click()
  await expect(page.getByRole('heading', { name: '听完了 2 个' })).toBeVisible({ timeout: 20000 })
  expect(requests.filter(item => item.startsWith('zh-CN')).map(item => item.slice(6))).toEqual(['结账', '会议'])
  expect(requests.filter(item => item.startsWith('ja')).length).toBeGreaterThanOrEqual(2)
  await expect(page.getByRole('alert')).toHaveCount(0)
})
