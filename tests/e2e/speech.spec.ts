import { test, expect, type Page } from '@playwright/test'

// 模拟安卓 Chrome：语音列表为空。记录交给系统朗读的请求和 Web Audio 实际播放的音频。
async function emptyVoices(page: Page) {
  await page.addInitScript(() => {
    const spoken: string[] = []
    const played: { seconds: number; peak: number }[] = []
    Object.defineProperty(window, '__spokenLangs', { value: spoken })
    Object.defineProperty(window, '__played', { value: played })
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, value: class { lang = ''; voice = null; constructor(public text: string) {} } })
    const speech = new EventTarget()
    Object.assign(speech, {
      getVoices: () => [],
      cancel: () => undefined,
      speak: (utterance: SpeechSynthesisUtterance) => {
        spoken.push(utterance.lang + (utterance.voice ? ':voice' : ':system'))
        utterance.onstart?.call(utterance, new Event('start') as SpeechSynthesisEvent)
        setTimeout(() => utterance.onend?.call(utterance, new Event('end') as SpeechSynthesisEvent), 20)
      },
    })
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: speech })
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (this: AudioBufferSourceNode, ...args: Parameters<AudioBufferSourceNode['start']>) {
      const data = this.buffer?.getChannelData(0) ?? new Float32Array()
      let peak = 0
      for (const value of data) peak = Math.max(peak, Math.abs(value))
      played.push({ seconds: this.buffer?.duration ?? 0, peak })
      return start.apply(this, args)
    }
  })
}

async function openDictation(page: Page) {
  await page.setViewportSize({ width: 412, height: 915 })
  await page.goto('/')
  await page.getByLabel('日语原文').fill('運用')
  await page.getByRole('button', { name: '保存到收件箱' }).click()
  await expect(page.getByRole('status')).toHaveText('已保存到收件箱。')
  await page.getByRole('link', { name: '收件箱', exact: true }).click()
  await page.getByRole('link', { name: '整理这条原文' }).click()
  await page.getByLabel('假名', { exact: true }).first().fill('うんよう')
  await page.getByRole('button', { name: '确认所选候选入库' }).click()
  await expect(page.getByRole('heading', { name: '知识库', exact: true })).toBeVisible()
  await page.getByRole('link', { name: '学习', exact: true }).click()
  await page.getByRole('combobox', { name: '训练模式' }).selectOption('dictation')
}

test('没有日语语音时默认用内置离线引擎合成并播放日语', async ({ page }) => {
  test.setTimeout(180_000)
  await emptyVoices(page)
  await openDictation(page)
  // 等 Service Worker 接管页面，之后下载的引擎才会进入离线缓存。
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), undefined, { timeout: 30_000 })
  const voice = page.getByRole('combobox', { name: '日语语音' })
  await expect(voice).toHaveValue('offline')
  await expect(voice.locator('option:checked')).toHaveText('内置离线日语引擎')
  await page.getByRole('button', { name: '播放日语' }).click()
  await expect(page.getByText('本题已播放 1 次')).toBeVisible({ timeout: 150_000 })
  const played = await page.evaluate(() => (window as unknown as { __played: { seconds: number; peak: number }[] }).__played)
  expect(played).toHaveLength(1)
  expect(played[0].seconds).toBeGreaterThan(0.3)
  expect(played[0].seconds).toBeLessThan(5)
  expect(played[0].peak).toBeGreaterThan(0.05)
  expect(await page.evaluate(() => (window as unknown as { __spokenLangs: string[] }).__spokenLangs)).toEqual([])
  await expect(page.getByRole('button', { name: '播放日语' })).toBeVisible()
  // 再播放一次直接使用已合成的音频。
  await page.getByRole('button', { name: '播放日语' }).click()
  await expect(page.getByText('本题已播放 2 次')).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(412)
  // 断网后重新打开：引擎和声音模型都来自 Service Worker 缓存。
  await expect.poll(() => page.evaluate(async () => (await (await caches.open('kotoba-tts-engine')).keys()).length), { timeout: 60_000 }).toBe(5)
  await page.context().setOffline(true)
  await page.reload()
  await page.getByRole('combobox', { name: '训练模式' }).selectOption('dictation')
  await page.getByRole('button', { name: '播放日语' }).click()
  await expect(page.getByText('本题已播放 1 次')).toBeVisible({ timeout: 60_000 })
  await page.context().setOffline(false)
})

test('可改用系统默认朗读，选择会被记住', async ({ page }) => {
  await emptyVoices(page)
  await openDictation(page)
  await page.getByRole('combobox', { name: '日语语音' }).selectOption('system')
  await page.getByRole('button', { name: '播放日语' }).click()
  await expect(page.getByText('本题已播放 1 次')).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { __spokenLangs: string[] }).__spokenLangs)).toEqual(['ja-JP:system'])
  await page.reload()
  await expect(page.getByRole('combobox', { name: '日语语音' })).toHaveValue('system')
})
