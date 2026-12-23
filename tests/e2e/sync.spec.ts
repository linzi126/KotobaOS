import { expect, test, type BrowserContext, type Page } from '@playwright/test'

// 假 GitHub：拦截 api.github.com 的 Contents API，两台「设备」（两个浏览器上下文）共用一个文件。
const remote = { sha: '', text: '', tokens: new Set<string>(), expired: false, hang: false }

async function device(context: BrowserContext) {
  await context.route('https://api.github.com/**', async route => {
    const request = route.request()
    if (remote.hang) return
    expect(request.url()).toContain('/repos/linzi126/zhanggao-data/contents/kotoba-sync.json')
    if (request.headers().authorization !== 'Bearer github_pat_e2e_token' || remote.expired) return route.fulfill({ status: 401, body: '{}' })
    remote.tokens.add(request.headers().authorization ?? '')
    if (request.method() === 'GET') {
      if (!remote.sha) return route.fulfill({ status: 404, body: '{}' })
      return route.fulfill({ json: { sha: remote.sha, encoding: 'base64', content: Buffer.from(remote.text).toString('base64') } })
    }
    const body = request.postDataJSON() as { content: string; sha?: string }
    if ((body.sha ?? '') !== remote.sha) return route.fulfill({ status: 409, body: '{}' })
    remote.text = Buffer.from(body.content, 'base64').toString('utf8')
    remote.sha = 'sha-' + Date.now()
    return route.fulfill({ json: { content: { sha: remote.sha } } })
  })
  return context.newPage()
}

async function add(page: Page, text: string, meaning: string) {
  await page.goto('/#/add?mode=manual')
  await page.getByLabel('日语 *').fill(text)
  await page.getByLabel('中文意思').fill(meaning)
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByText('已收录「' + text + '」')).toBeVisible()
}
const saved = () => (JSON.parse(remote.text).backup.entries as { text: string }[]).map(row => row.text).sort()

test('GitHub 同步：连接一次；改动后提示上传；另一台扫码连接，启动时提示更新；令牌失效后重新连接', async ({ browser }) => {
  const phone = await device(await browser.newContext())
  await phone.setViewportSize({ width: 360, height: 780 })
  const prompt = phone.getByRole('status', { name: '同步提示' })
  await add(phone, '取り急ぎ', '先简单（回复）')

  // 不用填仓库。填错的令牌不会保存。
  await phone.goto('/#/settings')
  const section = phone.getByRole('region', { name: 'GitHub 同步' })
  const token = section.getByLabel('访问令牌，或另一台手机的同步链接')
  await token.fill('github_pat_wrong_token')
  await section.getByRole('button', { name: '连接', exact: true }).click()
  await expect(section.getByRole('alert')).toContainText('令牌无效')
  expect(await phone.evaluate(() => localStorage.getItem('kotoba-github-sync'))).toBeNull()
  await token.fill('github_pat_e2e_token')
  await section.getByRole('button', { name: '连接', exact: true }).click()
  await expect(section.getByRole('status').first()).toContainText('已保存到 GitHub')
  expect(saved()).toEqual(['取り急ぎ'])
  expect(remote.text).not.toContain('github_pat_e2e_token')

  // 第二台设备：打开同步链接，点一下就拿到全部数据。
  await section.getByRole('button', { name: '连接新手机' }).click()
  await expect(section.getByRole('img', { name: '同步链接二维码' })).toBeVisible()
  await expect.poll(() => phone.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  await phone.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await section.getByRole('button', { name: '复制同步链接' }).click()
  await expect(section.getByRole('button', { name: '已复制同步链接' })).toBeVisible()
  const link = await phone.evaluate(() => navigator.clipboard.readText())
  const laptop = await device(await browser.newContext())
  await laptop.goto(link.replace(/^https?:\/\/[^/]+/, ''))
  await expect(laptop).toHaveURL(/#\/settings$/)
  const other = laptop.getByRole('region', { name: 'GitHub 同步' })
  await other.getByRole('button', { name: '开始同步' }).click()
  await expect(other.getByRole('status').first()).toContainText('新增 1')
  await laptop.goto('/#/library')
  await expect(laptop.getByText('先简单（回复）')).toBeVisible()

  // 改动后先提示，不自动上传；收录页不打断，点「上传」才写入。
  await add(phone, '予約', '预约')
  await phone.waitForTimeout(3000)
  await expect(prompt).toHaveCount(0)
  await phone.goto('/#/')
  await expect(prompt).toContainText('这台手机有 1 条改动还没上传')
  expect(saved()).toEqual(['取り急ぎ'])
  await expect.poll(() => phone.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  await prompt.getByRole('button', { name: '稍后' }).click()
  await expect(prompt).toHaveCount(0)
  await phone.reload()
  await prompt.getByRole('button', { name: '上传' }).click()
  await expect(prompt).toHaveCount(0)
  expect(saved()).toEqual(['予約', '取り急ぎ'].sort())

  // 另一台启动时提示更新，点了才写入本机。
  const news = laptop.getByRole('status', { name: '同步提示' })
  await laptop.reload()
  await expect(news).toContainText('GitHub 上有新数据')
  await expect(news).toContainText('新增 1')
  await expect(laptop.locator('.entry-row')).toHaveCount(1)
  await news.getByRole('button', { name: '更新' }).click()
  await expect(laptop.locator('.entry-row')).toHaveCount(2)

  // 选了「不再提示」后，删除直接上传。
  await laptop.goto('/#/settings')
  await laptop.getByLabel('有变化时直接同步，不再提示').check()
  await laptop.goto('/#/library')
  await laptop.getByRole('link', { name: /取り急ぎ/ }).click()
  await laptop.getByRole('button', { name: '删除这条表达' }).click()
  await laptop.getByRole('button', { name: '确认删除' }).click()
  await expect.poll(() => saved(), { timeout: 10_000 }).toEqual(['予約'])

  // 令牌过期：提示重新连接，本机数据不变。
  remote.expired = true
  await phone.goto('/#/library')
  await phone.reload()
  await expect(prompt).toContainText('令牌已失效')
  await prompt.getByRole('link', { name: '重新连接' }).click()
  await expect(section).toContainText('换一个新的就能继续同步')
  remote.expired = false
  await token.fill('github_pat_e2e_token')
  await section.getByRole('button', { name: '连接', exact: true }).click()
  await expect(section.getByRole('status').first()).toContainText('删除 1')

  // 断开：本机令牌删除，数据保留。
  await section.getByText('更多', { exact: true }).click()
  await section.getByRole('button', { name: '断开这台手机' }).click()
  await expect(token).toBeVisible()
  expect(await phone.evaluate(() => localStorage.getItem('kotoba-github-sync'))).toBeNull()
  await phone.goto('/#/library')
  await expect(phone.locator('.entry-row')).toHaveCount(1)
})

test('GitHub 不回应时同步不会一直卡住：马上有反应，超时后说明，恢复后能重试', async ({ browser }) => {
  Object.assign(remote, { sha: '', text: '', expired: false, hang: false })
  const page = await device(await browser.newContext())
  await page.goto('/#/settings')
  const section = page.getByRole('region', { name: 'GitHub 同步' })
  const now = section.getByRole('button', { name: '立即同步' })
  await section.getByLabel('访问令牌，或另一台手机的同步链接').fill('github_pat_e2e_token')
  await section.getByRole('button', { name: '连接', exact: true }).click()
  await expect(now).toBeEnabled()

  // 启动检查卡住时点「立即同步」：不等它，直接同步成功。
  remote.hang = true
  const stuck = page.waitForRequest('https://api.github.com/**')
  await page.reload()
  await stuck
  remote.hang = false
  await now.click()
  await expect(section.getByRole('status').first()).toContainText('已是最新', { timeout: 3000 })

  // 一直没有回应：先显示正在同步，到时间后说明原因，恢复后重试成功。
  await page.clock.install()
  await add(page, '予約', '预约')
  await page.clock.runFor(3000)
  await page.goto('/#/')
  const prompt = page.getByRole('status', { name: '同步提示' })
  remote.hang = true
  // 等请求真的发出去再拨快时钟，否则等待还没开始计时。
  const sent = page.waitForRequest('https://api.github.com/**')
  await prompt.getByRole('button', { name: '上传' }).click()
  await expect(prompt.getByRole('button', { name: '正在同步…' })).toBeDisabled()
  await sent
  await page.clock.runFor(21_000)
  await expect(prompt.getByRole('alert')).toContainText('GitHub 一直没有回应')
  remote.hang = false
  await prompt.getByRole('button', { name: '重试' }).click()
  await expect(prompt).toHaveCount(0)
  expect(saved()).toEqual(['予約'])
})
