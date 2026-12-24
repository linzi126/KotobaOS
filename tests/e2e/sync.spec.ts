import { expect, test, type BrowserContext, type Page, type Route } from '@playwright/test'

// 假 GitHub：拦截 api.github.com 的 Contents API，两台「设备」（两个浏览器上下文）共用一个文件。
const remote = { sha: '', text: '', tokens: new Set<string>(), expired: false, hang: false, stuck: [] as Route[] }

async function device(context: BrowserContext) {
  await context.route('https://api.github.com/**', async route => {
    const request = route.request()
    if (remote.hang) { remote.stuck.push(route); return }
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
/** 切到别的应用、再回来。 */
const show = (page: Page, state: 'hidden' | 'visible') => page.evaluate(state => {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
  document.dispatchEvent(new Event('visibilitychange'))
}, state)
const saved = () => (JSON.parse(remote.text).backup.entries as { text: string }[]).map(row => row.text).sort()

test('GitHub 同步：连接一次；收录后在后台自动上传，不弹提示；另一台扫码连接，打开就是最新；令牌失效后重新连接', async ({ browser }) => {
  test.setTimeout(90_000)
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

  // 收录后不弹提示：停下来几秒后在后台自动上传。
  await add(phone, '予約', '预约')
  await phone.goto('/#/')
  await expect.poll(() => saved(), { timeout: 12_000 }).toEqual(['予約', '取り急ぎ'].sort())
  await expect(prompt).toHaveCount(0)
  // 切到别的应用后不同步（手机会冻结它，冻在一半会锁住词库），回来马上接着传。
  await add(phone, '電車', '电车')
  await show(phone, 'hidden')
  await phone.waitForTimeout(6000)
  expect(saved()).toEqual(['予約', '取り急ぎ'].sort())
  await show(phone, 'visible')
  await expect.poll(() => saved(), { timeout: 5000 }).toEqual(['予約', '取り急ぎ', '電車'].sort())

  // 另一台打开时自动拿到新数据，页面直接更新，不用点。
  await laptop.goto('/#/library')
  await laptop.reload()
  await expect(laptop.locator('.entry-row')).toHaveCount(3)
  await expect(laptop.getByRole('status', { name: '同步提示' })).toHaveCount(0)

  // 删除也一样。
  await laptop.getByRole('link', { name: /取り急ぎ/ }).click()
  await laptop.getByRole('button', { name: '删除这条表达' }).click()
  await laptop.getByRole('button', { name: '确认删除' }).click()
  await expect(laptop.getByRole('button', { name: '确认删除' })).toHaveCount(0)
  await expect.poll(() => saved(), { timeout: 12_000 }).toEqual(['予約', '電車'].sort())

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
  await expect(phone.locator('.entry-row')).toHaveCount(2)
})

test('GitHub 不回应时页面照常能用，失败后说明，恢复后能重试', async ({ browser }) => {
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

  // 同步卡着的时候页面照常能用；断了以后说明原因，恢复后重试成功。
  await add(page, '予約', '预约')
  await page.goto('/#/settings')
  remote.hang = true
  const sent = page.waitForRequest('https://api.github.com/**')
  await now.click()
  await expect(section.getByRole('status').first()).toContainText('正在同步…')
  await sent
  await add(page, '電車', '电车')
  await page.goto('/#/library')
  await expect(page.locator('.entry-row')).toHaveCount(2)
  await page.goto('/#/settings')
  for (const route of remote.stuck.splice(0)) await route.abort()
  await expect(section.getByRole('status').first()).toContainText('连不上 GitHub')
  remote.hang = false
  await now.click()
  await expect(section.getByRole('status').first()).toContainText('已保存到 GitHub')
  expect(saved()).toEqual(['予約', '電車'].sort())
})

test('同步到一半切到别的应用：线程马上停下、不报错，回来接着同步', async ({ browser }) => {
  Object.assign(remote, { sha: '', text: '', expired: false, hang: false })
  const page = await device(await browser.newContext())
  await page.goto('/#/settings')
  const section = page.getByRole('region', { name: 'GitHub 同步' })
  await section.getByLabel('访问令牌，或另一台手机的同步链接').fill('github_pat_e2e_token')
  await section.getByRole('button', { name: '连接', exact: true }).click()
  await expect(section.getByRole('button', { name: '立即同步' })).toBeEnabled()
  await add(page, '予約', '预约')
  await page.goto('/#/settings')
  remote.hang = true
  const sent = page.waitForRequest('https://api.github.com/**')
  await section.getByRole('button', { name: '立即同步' }).click()
  await sent
  await show(page, 'hidden')
  await expect.poll(() => page.workers().length).toBe(0)
  await expect(section.getByRole('status').first()).not.toContainText(/正在同步|连不上|停下/)
  remote.hang = false
  await show(page, 'visible')
  await expect.poll(() => saved(), { timeout: 5000 }).toEqual(['予約'])
})
