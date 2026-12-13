import { test, expect } from '@playwright/test'

// 模拟安卓 Chrome：语音列表为空，但系统仍可按 ja-JP 朗读。
test('语音列表为空时仍交给系统日语朗读并提示安装方法', async ({ page }) => {
  await page.addInitScript(() => {
    const spoken: string[] = []
    Object.defineProperty(window, '__spokenLangs', { value: spoken })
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
  })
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
  await expect(page.getByRole('combobox', { name: '日语语音' })).toContainText('系统默认日语')
  await page.getByRole('button', { name: '播放日语' }).click()
  await expect(page.getByText('本题已播放 1 次')).toBeVisible()
  await expect(page.getByText(/已交给系统默认的日语朗读/)).toBeVisible()
  await expect(page.getByText('没有可用的本地日语语音')).toHaveCount(0)
  expect(await page.evaluate(() => (window as unknown as { __spokenLangs: string[] }).__spokenLangs)).toEqual(['ja-JP:system'])
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(412)
})
