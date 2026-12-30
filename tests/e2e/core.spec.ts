import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'

async function addEntry(page: Page, text: string, meaning: string, scene: string, example = '') {
  await page.goto('/#/add?mode=manual')
  await page.getByLabel('日语 *').fill(text)
  await page.getByLabel('中文意思').fill(meaning)
  const chip = page.getByRole('button', { name: scene, exact: false }).filter({ hasText: scene })
  if (await chip.first().getAttribute('aria-pressed') !== 'true') await chip.first().click()
  if (example) {
    await page.getByText('原句、备注和来源').click()
    await page.getByLabel('遇到时的原句 / 例句').fill(example)
  }
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByText('已收录「' + text + '」')).toBeVisible()
}

test('首次打开：默认场景地图，收录后进入场景并在刷新后保留', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '今天' })).toBeVisible()
  await expect(page.getByRole('link', { name: /餐厅/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /会议/ })).toBeVisible()
  await page.getByRole('link', { name: '收录第一条表达' }).click()
  await page.getByRole('tab', { name: '手动填写' }).click()

  await page.getByLabel('日语 *').fill('お会計お願いします')
  await expect(page.getByRole('button', { name: '句子' })).toHaveAttribute('aria-pressed', 'false')
  await page.getByLabel('中文意思').fill('麻烦结账')
  await page.getByRole('button', { name: '餐厅' }).click()
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByText('已收录「お会計お願いします」')).toBeVisible()
  // 场景选择保留，表单清空，可以继续收录下一条。
  await expect(page.getByLabel('日语 *')).toHaveValue('')
  await expect(page.getByRole('button', { name: '餐厅' })).toHaveAttribute('aria-pressed', 'true')

  await page.reload()
  await page.getByRole('link', { name: '场景', exact: true }).click()
  const tile = page.getByRole('link', { name: /餐厅/ })
  await expect(tile).toContainText('1 条')
  // 默认只显示有收录的场景，切到「全部」显示其他场景，选择刷新后保留。
  const filter = page.getByRole('radiogroup', { name: '显示哪些场景' })
  await expect(filter.getByRole('radio', { name: /有收录（1）/ })).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByRole('link', { name: /会议/ })).toHaveCount(0)
  await filter.getByRole('radio', { name: /全部/ }).click()
  await expect(page.getByRole('link', { name: /会议/ })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('link', { name: /会议/ })).toBeVisible()
  await page.getByRole('radiogroup', { name: '显示哪些场景' }).getByRole('radio', { name: /有收录/ }).click()
  await expect(page.getByRole('link', { name: /会议/ })).toHaveCount(0)
  await tile.click()
  await expect(page.getByRole('heading', { name: /餐厅/ })).toBeVisible()
  await expect(page.getByText('お会計お願いします')).toBeVisible()
  await expect(page.getByText('麻烦结账')).toBeVisible()
})

test('收录草稿在刷新后恢复，查重提示已有表达', async ({ page }) => {
  await addEntry(page, '見直す', '重新审视', '会议')
  await page.getByLabel('日语 *').fill('みなおす予定')
  await page.reload()
  await page.getByRole('tab', { name: '手动填写' }).click()
  await expect(page.getByLabel('日语 *')).toHaveValue('みなおす予定')
  await page.getByLabel('日语 *').fill('見直す')
  await expect(page.getByText('词库里已有：')).toBeVisible()
  await expect(page.getByRole('link', { name: '見直す（重新审视）' })).toBeVisible()
})

test('手动填写：上一条的读音查询晚返回时，不会填进下一条', async ({ page }) => {
  let release = () => {}
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route('**/morphology/**', async route => { await gate; await route.continue() })
  await page.goto('/#/add?mode=manual')
  await page.getByLabel('日语 *').fill('見直す予定')
  await page.waitForRequest(/morphology/)
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByText('已收录「見直す予定」')).toBeVisible()
  // 旧查询在连续输入下一条时返回。下一条是句子，不会自己推测读音，读音应保持空白。
  release()
  await page.getByLabel('日语 *').pressSequentially('申し訳ございませんが、少々お待ちくださいませ。', { delay: 150 })
  await page.waitForTimeout(600)
  await expect(page.getByLabel('读音')).toHaveValue('')
})

test('复习：认读题显示答案后评分，撤销后可以重新评分，完成后显示结束', async ({ page }) => {
  await addEntry(page, '取り急ぎ', '先简单（回复）', '邮件')
  await page.getByRole('link', { name: /复习/ }).first().click()
  await expect(page.getByText('这是什么意思？')).toBeVisible()
  await expect(page.locator('.target')).toContainText('取り急ぎ')
  await expect(page.getByText('邮件・文书')).toBeVisible()
  await page.getByRole('button', { name: '显示答案' }).click()
  await expect(page.getByText('先简单（回复）')).toBeVisible()
  await page.getByRole('button', { name: /^简单/ }).click()
  await expect(page.getByText('完成 1 条，今天的复习结束了')).toBeVisible()

  await page.getByRole('button', { name: /撤销「取り急ぎ」/ }).click()
  await expect(page.getByRole('button', { name: '显示答案' })).toBeVisible()
  await page.keyboard.press('Space')
  await page.keyboard.press('4')
  await expect(page.getByText('完成 1 条，今天的复习结束了')).toBeVisible()
  await page.goto('/#/library')
  await expect(page.locator('.entry-row')).toHaveCount(1)
  await expect(page.locator('.entry-row .dot')).toHaveClass(/m-learning|m-familiar/)
})

test('场景演练：看中文说日语，不熟的加入今天的复习', async ({ page }) => {
  await addEntry(page, '予約していた田中です', '我是预约过的田中', '餐厅')
  await addEntry(page, 'おすすめは何ですか', '有什么推荐的吗', '餐厅')
  await page.goto('/')
  await page.getByRole('link', { name: /餐厅/ }).click()
  await page.getByRole('link', { name: /场景演练/ }).click()
  await page.getByRole('button', { name: '演练 10 条' }).click()
  for (let index = 0; index < 2; index++) {
    await expect(page.getByText('在餐厅里，你会怎么说？')).toBeVisible()
    await page.getByRole('button', { name: '看答案' }).click()
    await page.getByRole('button', { name: index === 0 ? '还不熟' : '能调出来' }).click()
  }
  await expect(page.getByText('演练完成：1 / 2 条能调出来')).toBeVisible()
  await page.getByRole('button', { name: '把这些加入今天的复习' }).click()
  await expect(page.getByText('已加入今天的复习')).toBeVisible()
})

test('自动整理（离线）：多行输入，自动推测场景，预览后逐条收录或全部收录，词库检索、编辑和二次确认删除', async ({ page }) => {
  await page.goto('/#/add')
  await page.getByLabel(/输入日语/).fill('議事録｜会议记录\nお会計お願いします\n議事録')
  await page.reload()
  await expect(page.getByLabel(/输入日语/)).toHaveValue(/議事録/)
  await page.getByRole('button', { name: '预览', exact: true }).click()
  // 首次离线分词最多等 8 秒，等输入框恢复后再核对全部预览。
  await expect(page.getByLabel(/输入日语/)).toBeEnabled({ timeout: 12_000 })
  await expect(page.getByRole('heading', { name: '预览 2 条' })).toBeVisible()
  const first = page.getByRole('article', { name: '预览：議事録' })
  await expect(first).toContainText('会议记录')
  await expect(first).toContainText('会议')
  const second = page.getByRole('article', { name: '预览：お会計お願いします' })
  await expect(second).toContainText('餐厅')
  await expect(second.getByRole('link', { name: '在 MOJi 辞書中查看' })).toHaveAttribute('href', 'https://www.mojidict.com/searchText/' + encodeURIComponent('お会計お願いします'))
  // 刷新后预览的草稿仍在。
  await page.reload()
  await expect(page.getByRole('heading', { name: '预览 2 条' })).toBeVisible()
  await second.getByRole('button', { name: '修改' }).click()
  await page.getByLabel('中文意思').fill('麻烦结账')
  await page.locator('.entry-form').getByRole('button', { name: '收录', exact: true }).click()
  await expect(page.getByText('已收录「お会計お願いします」')).toBeVisible()
  await page.getByRole('article', { name: '预览：議事録' }).getByRole('button', { name: '收录', exact: true }).click()
  await expect(page.getByText('已收录「議事録」')).toBeVisible()
  await expect(page.getByRole('heading', { name: /预览/ })).toHaveCount(0)

  await page.goto('/#/scene/scene-scene:restaurant')
  await expect(page.getByText('麻烦结账')).toBeVisible()

  await page.goto('/#/library')
  await page.getByLabel('搜索', { exact: true }).fill('记录')
  await expect(page.locator('.entry-row')).toHaveCount(1)
  await page.getByRole('link', { name: /議事録/ }).click()
  // 词条页默认是卡片，点「编辑」才出现表单；保存后回到卡片。
  await expect(page.getByRole('region', { name: '表达内容' })).toContainText('会议记录')
  await expect(page.getByLabel('读音')).toHaveCount(0)
  await page.getByRole('button', { name: '编辑', exact: true }).click()
  await page.getByLabel('读音').fill('ぎじろく')
  await page.getByRole('button', { name: '保存修改' }).click()
  await expect(page.getByText('已保存。')).toBeVisible()
  await expect(page.getByRole('region', { name: '表达内容' })).toContainText('ぎじろく')
  await page.getByRole('button', { name: '收藏', exact: true }).click()
  await expect(page.getByRole('button', { name: '已收藏' })).toBeVisible()

  await page.getByRole('button', { name: '删除这条表达' }).click()
  await page.getByRole('button', { name: '确认删除' }).click()
  await expect(page).toHaveURL(/#\/library$/)
  await expect(page.locator('.entry-row')).toHaveCount(1)
})

test('新建场景、在词库按场景筛选、删除场景后表达保留', async ({ page }) => {
  await page.goto('/#/scenes')
  await page.getByLabel('标记').fill('髪')
  await page.getByLabel('名称').fill('美容院')
  await page.getByLabel('分组').fill('生活')
  await page.getByRole('button', { name: '新建' }).click()
  await expect(page.getByText('已新建「美容院」。')).toBeVisible()
  await addEntry(page, '短めでお願いします', '请剪短一点', '美容院')
  await page.goto('/#/scenes')
  const row = page.locator('.scene-admin li').filter({ hasText: '美容院' })
  await row.getByRole('button', { name: '删除' }).click()
  await row.getByRole('button', { name: '确认' }).click()
  await expect(page.locator('.scene-admin li').filter({ hasText: '美容院' })).toHaveCount(0)
  await page.goto('/#/library?scene=-')
  await expect(page.getByText('短めでお願いします')).toBeVisible()
})

test('备份下载后在另一台设备预览并恢复，可以撤销', async ({ page, browser }) => {
  await addEntry(page, '振り込み', '汇款', '银行')
  await page.goto('/#/settings')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出到本地' }).click()
  const file = await (await download).path()
  const content = JSON.parse(await readFile(file, 'utf8'))
  expect(content).toMatchObject({ format: 'kotoba-os', version: 2 })
  expect(content.entries[0].text).toBe('振り込み')
  await expect(page.getByText('备份文件已生成')).toBeVisible()

  // 内容和本机一样时直接说明，不出现点了没变化的「确认恢复」。
  await page.locator('input[type="file"]').setInputFiles(file)
  await expect(page.getByText(/^不用恢复：备份里的 1 条词汇、\d+ 个场景，和本机的完全一样。$/)).toBeVisible()
  await expect(page.getByRole('button', { name: '确认恢复' })).toHaveCount(0)

  const other = await browser.newContext()
  try {
    const second = await other.newPage()
    await second.goto('/#/settings')
    // 从 GitHub 下载的同步文件也能直接恢复。
    const { stories, ...backup } = content
    const synced = { format: 'kotoba-os-sync', version: 1, savedAt: content.exportedAt, backup, stories, deleted: { scenes: {}, entries: {}, reviewLog: {}, stories: {} } }
    await second.locator('input[type="file"]').setInputFiles({ name: 'kotoba-sync.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(synced)) })
    await expect(second.getByText('词汇：新增 1 条', { exact: true })).toBeVisible()
    await second.getByRole('button', { name: '取消', exact: true }).click()
    await second.locator('input[type="file"]').setInputFiles(file)
    await expect(second.getByText('词汇：新增 1 条', { exact: true })).toBeVisible()
    // 别的页面占着词库时：说明在等什么，空出来后自动完成。
    const holder = await other.newPage()
    await holder.goto('/#/settings')
    await holder.evaluate(() => new Promise<void>(resolve => {
      const request = indexedDB.open('kotoba-os')
      request.onsuccess = () => {
        const store = request.result.transaction([...request.result.objectStoreNames], 'readonly').objectStore('settings')
        Object.assign(window, { hold: true })
        const spin = () => { if ((window as unknown as { hold: boolean }).hold) store.get('x').onsuccess = spin }
        spin()
        resolve()
      }
    }))
    await second.getByRole('button', { name: '确认恢复' }).click()
    await expect(second.getByRole('button', { name: '正在恢复…' })).toBeDisabled()
    await expect(second.getByRole('alert')).toContainText('词库暂时没有回应', { timeout: 9000 })
    await holder.evaluate(() => { Object.assign(window, { hold: false }) })
    await expect(second.getByText('恢复完成。词汇：新增 1 条。')).toBeVisible()
    await second.goto('/#/library')
    await expect(second.getByText('振り込み')).toBeVisible()
    await second.goto('/#/settings')
    await second.locator('#backup summary').click()
    await second.getByRole('button', { name: '撤销上次恢复' }).click()
    await expect(second.getByText('已撤销上次恢复。')).toBeVisible()
    await second.goto('/#/library')
    await expect(second.locator('.entry-row')).toHaveCount(0)
  } finally { await other.close() }
})

test('朗读：有日语语音时用系统语音；没有时改用 Google 在线朗读且不带来源页', async ({ browser }) => {
  const spoken: string[] = []
  const withVoice = await browser.newContext()
  await withVoice.exposeFunction('recordSpeech', (text: string) => { spoken.push(text) })
  await withVoice.addInitScript(() => {
    const voice = { name: 'Test JA', lang: 'ja_JP', localService: true, default: false, voiceURI: 'test' }
    Object.defineProperty(window.speechSynthesis, 'getVoices', { value: () => [voice] })
    Object.defineProperty(window.speechSynthesis, 'speak', {
      value: (utterance: SpeechSynthesisUtterance) => {
        ;(window as unknown as { recordSpeech(text: string): void }).recordSpeech(utterance.text + '|' + utterance.lang)
        setTimeout(() => utterance.onend?.(new Event('end') as SpeechSynthesisEvent), 10)
      },
    })
  })
  try {
    const page = await withVoice.newPage()
    await addEntry(page, '恐れ入ります', '不好意思（客气）', '寒暄')
    await page.goto('/#/library')
    await page.locator('.entry-row').getByRole('button', { name: '朗读' }).click()
    await expect.poll(() => spoken).toContain('恐れ入ります|ja-JP')
  } finally { await withVoice.close() }

  const noVoice = await browser.newContext()
  await noVoice.addInitScript(() => {
    Object.defineProperty(window.speechSynthesis, 'getVoices', { value: () => [] })
  })
  try {
    const page = await noVoice.newPage()
    const requests: { url: string; referer?: string }[] = []
    await page.route('https://translate.google.com/**', async route => {
      requests.push({ url: route.request().url(), referer: route.request().headers().referer })
      await route.fulfill({ status: 503, body: '' })
    })
    await addEntry(page, '大丈夫です', '没问题', '寒暄')
    await page.goto('/#/library')
    await page.locator('.entry-row').getByRole('button', { name: '朗读' }).click()
    await expect(page.getByRole('alert')).toContainText('Google 在线朗读加载失败')
    expect(requests[0].url).toContain('tl=ja&q=' + encodeURIComponent('大丈夫です'))
    expect(requests[0].referer).toBeUndefined()
  } finally { await noVoice.close() }
})

test('手机宽度：底部导航、收录按钮和页面不横向溢出', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto('/')
  const nav = page.getByRole('navigation', { name: '主导航' })
  await expect(nav).toBeVisible()
  const box = (await nav.boundingBox())!
  expect(box.y + box.height).toBeGreaterThan(740)
  for (const name of ['复习', '词库', '场景', '设置']) {
    await page.getByRole('banner').getByRole('link', { name: new RegExp(name) }).click()
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  }
  await page.getByRole('link', { name: '收录新表达' }).click()
  await expect(page.getByRole('heading', { name: '收录' })).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
})

test('设置：每日新词数、主题和版本信息', async ({ page }) => {
  await page.goto('/#/settings')
  await page.getByLabel('每天最多学新表达').fill('3')
  await page.getByLabel('每天最多学新表达').blur()
  await page.getByRole('radio', { name: '深色' }).click()
  await page.reload()
  await expect(page.getByLabel('每天最多学新表达')).toHaveValue('3')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.getByTestId('app-version')).toHaveText(/\S+-\d{12}/)
  await expect(page.getByLabel('自动安装新版本')).toBeChecked()
})

test('JLPT 词库：按级别浏览、搜索，选词加入学习，撤销上次加入；收录时自动带出词库释义', async ({ page }) => {
  await page.goto('/#/library')
  await page.getByRole('link', { name: 'JLPT 词库' }).first().click()
  await expect(page.getByRole('heading', { name: 'JLPT 词库' })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'N5 共' })).toContainText('已收录 0 个')

  await page.getByLabel('搜索 JLPT 单词').fill('高校')
  await page.getByLabel('选择 高校', { exact: true }).check()
  await page.getByRole('tab', { name: 'N3' }).click()
  await expect(page.getByRole('tab', { name: 'N3' })).toHaveAttribute('aria-selected', 'true')
  await page.getByLabel('搜索 JLPT 单词').fill('')
  await expect(page.getByLabel('真题频度')).toBeVisible()
  await page.getByLabel('真题频度').selectOption('1')
  await page.getByRole('button', { name: '前 10 个' }).click()
  await expect(page.getByText('已选 10 个')).toBeVisible()
  await page.getByRole('button', { name: '加入学习…' }).click()
  await expect(page.getByText('将加入 10 个新词')).toBeVisible()
  await page.locator('.deck-confirm').getByRole('button', { name: /会议/ }).click()
  await page.getByRole('button', { name: '确认加入' }).click()
  await expect(page.getByText('已加入学习 10 个')).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'N3 共' })).toContainText('已收录 10 个')

  await page.getByRole('button', { name: '撤销上次加入' }).click()
  await expect(page.getByText('已撤销：移除 10 个')).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'N3 共' })).toContainText('已收录 0 个')

  await page.getByRole('tab', { name: 'N5' }).click()
  await page.getByLabel('搜索 JLPT 单词').fill('高校')
  await page.getByLabel('选择 高校', { exact: true }).check()
  await page.getByRole('button', { name: '加入学习…' }).click()
  await page.getByRole('button', { name: '确认加入' }).click()
  await expect(page.getByText('已加入学习 1 个')).toBeVisible()
  await page.goto('/#/library?q=高校')
  await expect(page.locator('.entry-list')).toContainText('高中')

  await page.goto('/#/add?mode=manual')
  await page.getByLabel('日语 *').fill('会計')
  await expect(page.getByText(/词典（JLPT N\d/)).toBeVisible()
  await page.getByRole('button', { name: '采用' }).click()
  await expect(page.getByLabel('中文意思')).not.toHaveValue('')
})

test('AI 聊天补全：复制提示词给 AI 聊天，粘贴回复预览 AI 结果；设置里批量补中文同样可用', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  let requests = 0
  await page.route('https://api.anthropic.com/**', route => { requests++; return route.abort() })
  await page.goto('/#/add')
  await expect(page.getByRole('button', { name: '✨ 整理' })).toHaveCount(0)
  await page.getByLabel(/输入日语/).fill('見直す\n取り急ぎ')
  await page.getByRole('button', { name: '预览', exact: true }).click()
  // 首次离线分词最多等 8 秒，等输入框恢复后再核对全部预览。
  await expect(page.getByLabel(/输入日语/)).toBeEnabled({ timeout: 12_000 })
  await expect(page.getByRole('article', { name: '预览：取り急ぎ' })).toBeVisible()

  await page.getByRole('button', { name: '复制提示词（2 条）' }).click()
  await expect(page.getByText('已复制 2 条的提示词')).toBeVisible()
  const prompt = await page.evaluate(() => navigator.clipboard.readText())
  expect(prompt).toContain('1. 見直す')
  expect(prompt).toContain('2. 取り急ぎ')
  expect(prompt).toContain('会议')

  const reply = '好的，以下是结果：\n```json\n' + JSON.stringify({ items: [
    { text: '見直す', reading: 'みなおす', meaning: '重新审视', kind: 'word', pos: '他动词·五段', jlpt: 'N2', jlptPoint: '自他动词区别', example: '計画を見直す。', exampleMeaning: '重新审视计划。', examples: [{ ja: '彼を見直した。', zh: '对他刮目相看。' }], note: '工作中常用。', scenes: ['会议'] },
    { text: 'とりいそぎ', reading: 'とりいそぎ', meaning: '先简单（回复）', kind: 'word', example: '取り急ぎご連絡まで。', exampleMeaning: '先简单联系一下。', note: '邮件结尾常用。', scenes: ['邮件・文书'] },
  ] }) + '\n```'
  // 一键粘贴：读剪贴板并替换回复框里原有的内容。
  await page.getByLabel('把 AI 的回复粘贴到这里').fill('旧的内容')
  await page.evaluate(text => navigator.clipboard.writeText(text), reply)
  await page.getByRole('button', { name: '粘贴 AI 回复（替换）' }).click()
  await expect(page.getByLabel('把 AI 的回复粘贴到这里')).toHaveValue(reply)
  await expect(page.getByText('已粘贴 AI 的回复')).toBeVisible()
  await page.getByRole('button', { name: '预览 AI 结果' }).click()
  await expect(page.getByText('已填入 2 条')).toBeVisible()
  const card = page.getByRole('article', { name: '预览：取り急ぎ' })
  await expect(card).toContainText('先简单（回复）')
  await expect(card).toContainText('取り急ぎご連絡まで。')
  await expect(card).toContainText('邮件')
  const kanji = page.getByRole('article', { name: '预览：見直す' })
  await expect(kanji).toContainText('词性：他动词·五段')
  await expect(kanji).toContainText('JLPT N2 · 考点：自他动词区别')
  await expect(kanji).toContainText('例：彼を見直した。（对他刮目相看。）')
  // 全部补好后提示面板收起，回复框已清空。
  await expect(page.getByLabel('把 AI 的回复粘贴到这里')).toHaveCount(0)
  await page.getByRole('button', { name: '全部收录' }).click()
  await expect(page.getByText('新增 2 条', { exact: false })).toBeVisible()
  await page.goto('/#/library?q=取り急ぎ')
  await expect(page.locator('.entry-list')).toContainText('先简单（回复）')

  // 设置：补中文意思也走复制粘贴，预览后写入。
  await page.goto('/#/add?mode=manual')
  await page.getByLabel('日语 *').fill('ご査収ください')
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByText('已收录「ご査収ください」')).toBeVisible()
  await page.goto('/#/settings')
  await page.getByRole('button', { name: /复制提示词（1 条）/ }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('ご査収ください')
  await page.getByLabel('把 AI 的回复粘贴到这里').fill('[{"text":"ご査収ください","meaning":"请查收","reading":"ごさしゅうください"}]')
  await page.getByRole('button', { name: '生成预览' }).click()
  await expect(page.getByLabel('ご査収ください 的中文意思')).toHaveValue('请查收')
  await page.getByRole('button', { name: '写入选中的 1 条' }).click()
  await expect(page.getByText('已写入 1 条')).toBeVisible()

  // 手动填写：表单里也可以复制这一条的提示词，粘贴回复后只填空白项。
  await page.goto('/#/add?mode=manual')
  await page.getByLabel('日语 *').fill('ご確認ください')
  await page.getByRole('button', { name: 'AI 聊天补全' }).click()
  await page.getByRole('button', { name: '复制提示词（1 条）' }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('1. ご確認ください')
  await page.getByLabel('把 AI 的回复粘贴到这里').fill('```json\n{"items":[{"text":"ご確認ください","reading":"ごかくにんください","meaning":"请确认","kind":"phrase","example":"資料をご確認ください。","exampleMeaning":"请确认资料。","note":"商务邮件常用。","scenes":["邮件・文书"]}]}\n```')
  await page.getByRole('button', { name: '填入表单' }).click()
  await expect(page.getByText('已填入表单，尚未保存。')).toBeVisible()
  await expect(page.getByLabel('中文意思')).toHaveValue('请确认')
  await expect(page.getByLabel('遇到时的原句 / 例句')).toHaveValue('資料をご確認ください。')
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByText('已收录「ご確認ください」')).toBeVisible()
  await page.getByLabel('日语 *').fill('会議')
  await page.getByRole('button', { name: 'AI 聊天补全' }).click()
  await page.getByLabel('把 AI 的回复粘贴到这里').fill(JSON.stringify({ items: [{ text: '会議', meaning: '会议' }] }))
  await page.getByRole('button', { name: '收录 AI 结果' }).click()
  await expect(page.getByText('已收录「会議」')).toBeVisible()
  expect(requests).toBe(0)
  // 旧版本保存过的 API Key 会被清掉。
  await page.evaluate(() => localStorage.setItem('kotoba-ai', '{"apiKey":"sk-ant-old"}'))
  await page.reload()
  await expect(page.getByLabel('日语 *')).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('kotoba-ai'))).toBeNull()
})

test('离线词典：收录时模糊查询，看中文意思、日语解释和例句，直接收录；中文反查；词条页显示词语关联', async ({ page }) => {
  await page.goto('/#/add')
  await page.getByLabel(/输入日语/).fill('会計')
  const dict = page.getByRole('region', { name: '词典查询' })
  await expect(dict.getByRole('button', { name: '查看 会計', exact: true })).toBeVisible()
  await expect(dict.getByRole('button', { name: '查看 会計士' })).toBeVisible()
  await dict.getByRole('button', { name: '查看 会計', exact: true }).click()
  const sheet = page.getByRole('dialog', { name: '会計 词条详情' })
  await expect(sheet.getByRole('heading', { name: '中文意思' })).toBeVisible()
  await expect(sheet.getByRole('heading', { name: '日语解释' })).toBeVisible()
  await expect(sheet.locator('ol.defs[lang="ja"] li').first()).toContainText('支払')
  await expect(sheet.getByText('かいけい', { exact: true })).toBeVisible()
  await sheet.getByRole('button', { name: '直接收录' }).click()
  await expect(sheet).toHaveCount(0)
  await expect(page.getByText('已收录「会計」')).toBeVisible()
  await page.getByRole('link', { name: '会計', exact: true }).click()
  await expect(page.locator('main')).toContainText('日语解释：')
  await page.goto('/#/add')

  // 中文反查。
  await page.getByLabel(/输入日语/).fill('结账')
  await expect(dict.getByRole('button', { name: '查看 会計', exact: true })).toBeVisible()
  await expect(dict.getByRole('button', { name: '查看 会計', exact: true })).toContainText('✓')

  // 不常用的词：查完整词表，中文意思来自中文维基词典，加入后自动填上中文意思。
  await page.getByLabel(/输入日语/).fill('杞憂')
  await dict.getByRole('button', { name: '查看 杞憂', exact: true }).click()
  const rare = page.getByRole('dialog', { name: '杞憂 词条详情' })
  await expect(rare.getByText('中文维基词典')).toBeVisible()
  await expect(rare.getByText(/无根据的恐惧/)).toBeVisible()
  await expect(rare.locator('ol.defs[lang="ja"]')).toContainText('心配')
  await rare.getByRole('button', { name: '直接收录' }).click()
  await expect(page.getByText('已收录「杞憂」')).toBeVisible()
  await page.getByRole('link', { name: '杞憂', exact: true }).click()
  await expect(page.locator('main')).toContainText('无根据的恐惧')

  // 词条页：词语关联，点未收录的词回到收录页查词典。
  await page.goto('/#/library')
  await page.getByRole('link', { name: /会計/ }).first().click()
  const related = page.getByRole('region', { name: '和「会計」相关' })
  await expect(related).toBeVisible()
  await related.getByRole('link', { name: '会計士', exact: true }).click()
  await expect(page.getByLabel(/输入日语/)).toHaveValue('会計士')
  await expect(dict.getByRole('button', { name: '查看 会計士' })).toBeVisible()
})

test('首页「今天」：点数字直接学新表达、复习到期、查看已收录', async ({ page }) => {
  await addEntry(page, '取り急ぎ', '先简单（回复）', '邮件')
  await page.goto('/')
  const today = page.getByRole('navigation', { name: '今天' })
  await expect(today.getByRole('link', { name: '已收录 1 条，查看词库' })).toBeVisible()

  await today.getByRole('link', { name: '新表达 1 条，开始学习' }).click()
  await expect(page.getByRole('heading', { name: '学新表达' })).toBeVisible()
  await expect(page.locator('.target')).toContainText('取り急ぎ')
  await page.getByRole('button', { name: '显示答案' }).click()
  await page.getByRole('button', { name: /^简单/ }).click()
  await expect(page.getByText('完成 1 条，今天的新表达学完了')).toBeVisible()

  await page.goto('/')
  await today.getByRole('link', { name: /待复习 0 条/ }).click()
  await expect(page.getByRole('heading', { name: '复习到期' })).toBeVisible()
  await expect(page.getByText('现在没有需要复习的表达')).toBeVisible()

  await page.goto('/')
  await today.getByRole('link', { name: '已收录 1 条，查看词库' }).click()
  await expect(page).toHaveURL(/#\/library$/)
  await expect(page.locator('.entry-row')).toHaveCount(1)
})
