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
    // 记录实际开始播放的音频（忽略点击时用于解锁的 0.1 秒静音片段）。
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      this.addEventListener('playing', () => { if (this.duration > 0.2) played.push({ seconds: this.duration, peak: -1 }) }, { once: true })
      return play.call(this)
    }
  })
}

async function openDictation(page: Page) {
  await page.setViewportSize({ width: 412, height: 915 })
  await page.goto('/')
  await page.getByLabel('日语原文').fill('運用')
  await page.getByText('稍后整理或补充来源', { exact: true }).click()
  await page.getByRole('button', { name: '保存到收件箱' }).click()
  await expect(page.getByRole('status')).toHaveText('已保存到收件箱。')
  await page.getByRole('link', { name: '收件箱', exact: true }).click()
  await page.getByRole('link', { name: '整理这条原文' }).click()
  await page.getByLabel('假名', { exact: true }).first().fill('うんよう')
  await page.getByRole('button', { name: '确认所选候选入库' }).click()
  await expect(page.getByRole('heading', { name: '知识库', exact: true })).toBeVisible()
  await page.goto('/#/dictation')
  await page.getByText('语音设置与帮助', { exact: true }).click()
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
  expect(played[0].seconds).toBeLessThan(8)
  expect(await page.evaluate(() => (window as unknown as { __spokenLangs: string[] }).__spokenLangs)).toEqual([])
  await expect(page.getByRole('button', { name: '播放日语' })).toBeVisible()
  await page.getByText('语音诊断').click()
  await expect(page.getByText('播放方式：音频播放器')).toBeVisible()
  const levels = (await page.getByText(/音量峰值/).textContent())?.match(/峰值 ([\d.]+)，放大后 ([\d.]+)/)
  // 合成带随机性，原始峰值每次不同（约 0.05–0.2）；验证确实放大了。
  expect(Number(levels?.[1])).toBeGreaterThan(0.02)
  expect(Number(levels?.[2])).toBeGreaterThan(Math.max(0.3, Number(levels?.[1]) * 2))
  // 再播放一次直接使用已合成的音频。
  await page.getByRole('button', { name: '播放日语' }).click()
  await expect(page.getByText('本题已播放 2 次')).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(412)
  // 断网后重新打开：引擎和声音模型都来自 Service Worker 缓存。
  await expect.poll(() => page.evaluate(async () => (await (await caches.open('kotoba-tts-engine')).keys()).length), { timeout: 60_000 }).toBe(5)
  await page.context().setOffline(true)
  await page.reload()
  await page.getByText('语音设置与帮助', { exact: true }).click()
  // 已缓存：不再提示下载，诊断显示 5/5 个文件在本机。
  await expect(page.getByText(/正在下载离线日语引擎/)).toHaveCount(0)
  await page.getByText('语音诊断').click()
  await expect(page.getByText('本机缓存 5/5 个文件（不再耗流量）')).toBeVisible()
  await page.getByRole('button', { name: '播放日语' }).click()
  await expect(page.getByText('本题已播放 1 次')).toBeVisible({ timeout: 60_000 })
  await page.context().setOffline(false)
})

test('可改用系统默认朗读，选择会被记住', async ({ page }) => {
  await emptyVoices(page)
  await openDictation(page)
  await page.getByRole('combobox', { name: '日语语音' }).selectOption('system')
  await expect(page.getByText(/“系统默认”可能读成中文或没有声音/)).toBeVisible()
  await page.getByRole('button', { name: '播放日语' }).click()
  await expect(page.getByText('本题已播放 1 次')).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { __spokenLangs: string[] }).__spokenLangs)).toEqual(['ja-JP:system'])
  await page.reload()
  await page.getByText('语音设置与帮助', { exact: true }).click()
  await expect(page.getByRole('combobox', { name: '日语语音' })).toHaveValue('system')
})

test('音频播放器被阻止时退回 Web Audio，诊断里的测试按钮可单独试播', async ({ page }) => {
  test.setTimeout(180_000)
  await emptyVoices(page)
  await page.addInitScript(() => {
    const started: number[] = []
    Object.defineProperty(window, '__webAudio', { value: started })
    HTMLMediaElement.prototype.play = () => Promise.reject(new DOMException('blocked', 'NotAllowedError'))
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (this: AudioBufferSourceNode, ...args: Parameters<AudioBufferSourceNode['start']>) {
      started.push(this.buffer?.duration ?? 0)
      return start.apply(this, args)
    }
  })
  await openDictation(page)
  await page.getByText('语音诊断').click()
  await page.getByRole('button', { name: '测试离线发音' }).click()
  await expect(page.getByText(/^已播放。/)).toBeVisible({ timeout: 150_000 })
  await expect(page.getByText('播放方式：Web Audio')).toBeVisible()
  await expect(page.getByText(/音频播放器被浏览器阻止：NotAllowedError/)).toBeVisible()
  const started = await page.evaluate(() => (window as unknown as { __webAudio: number[] }).__webAudio)
  expect(started).toHaveLength(1)
  expect(started[0]).toBeGreaterThan(1)
  await page.getByRole('button', { name: '播放日语' }).click()
  await expect(page.getByText('本题已播放 1 次')).toBeVisible({ timeout: 60_000 })
})

test('系统朗读失败时给出重试办法，不记成已经播放或忘记', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, value: class {} })
    const speech = new EventTarget()
    Object.assign(speech, {
      getVoices: () => [{ voiceURI: 'test-ja', name: '测试日语', lang: 'ja-JP', localService: true }],
      cancel: () => undefined,
      speak: (utterance: SpeechSynthesisUtterance) =>
        utterance.onerror?.call(utterance, new Event('error') as SpeechSynthesisErrorEvent),
    })
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: speech })
  })
  await openDictation(page)
  await page.getByRole('button', { name: '播放日语' }).click()
  await expect(page.getByRole('alert')).toContainText('日语朗读失败')
  await expect(page.getByText(/本题已播放/)).toHaveCount(0)
  await expect(page.getByRole('button', { name: '没听出来' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '核对答案' })).toBeDisabled()
  await page.getByRole('link', { name: '记忆复习', exact: true }).click()
  await expect(page.getByRole('heading', { name: '主动回忆' })).toBeVisible()
})
