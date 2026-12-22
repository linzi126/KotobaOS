import { expect, test, type BrowserContext, type Page } from '@playwright/test'

// 假 GitHub：拦截 api.github.com 的 Contents API，两台「设备」（两个浏览器上下文）共用一个文件。
const remote = { sha: '', text: '', tokens: new Set<string>() }

async function device(context: BrowserContext) {
  await context.route('https://api.github.com/**', async route => {
    const request = route.request()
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

async function turnOnSync(page: Page) {
  await page.goto('/#/settings')
  const section = page.getByRole('region', { name: 'GitHub 同步' })
  const advanced = section.getByText('手动令牌设置', { exact: true })
  if (process.env.VITE_GITHUB_SYNC_URL) await advanced.click()
  await section.getByLabel('仓库（用户名/仓库名）').fill('me/kotoba-data')
  await section.getByLabel('访问令牌').fill('github_pat_e2e_token')
  await section.getByRole('button', { name: '开始同步' }).click()
  return section
}

test('GitHub 同步：一台设备收录后保存到 GitHub，另一台打开同步后得到同样的词库；删除也会同步', async ({ browser }) => {
  const phone = await device(await browser.newContext())
  await phone.goto('/#/add?mode=manual')
  await phone.getByLabel('日语 *').fill('取り急ぎ')
  await phone.getByLabel('中文意思').fill('先简单（回复）')
  await phone.getByRole('button', { name: '保存', exact: true }).click()
  await expect(phone.getByText('已收录「取り急ぎ」')).toBeVisible()

  const section = await turnOnSync(phone)
  await expect(section.getByRole('status').first()).toContainText('已保存到 GitHub')
  const file = JSON.parse(remote.text)
  expect(file.format).toBe('kotoba-os-sync')
  expect(file.backup.entries.map((row: { text: string }) => row.text)).toEqual(['取り急ぎ'])
  expect(remote.text).not.toContain('github_pat_e2e_token')
  expect([...remote.tokens]).toEqual(['Bearer github_pat_e2e_token'])

  // 第二台设备：打开第一台复制的同步链接，不用再填令牌。
  await section.getByRole('button', { name: '显示二维码' }).click()
  await expect(section.getByRole('img', { name: '同步链接二维码' })).toBeVisible()
  await phone.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await section.getByRole('button', { name: '复制同步链接' }).click()
  await expect(section.getByRole('button', { name: '已复制同步链接' })).toBeVisible()
  const link = await phone.evaluate(() => navigator.clipboard.readText())
  expect(link).toMatch(/#\/settings\?sync=/)
  const laptop = await device(await browser.newContext())
  await laptop.goto(link.replace(/^https?:\/\/[^/]+/, ''))
  await expect(laptop).toHaveURL(/#\/settings$/)
  const other = laptop.getByRole('region', { name: 'GitHub 同步' })
  await expect(other.getByRole('region', { name: '从同步链接开启' })).toContainText('me/kotoba-data')
  await other.getByRole('button', { name: '开启同步' }).click()
  await expect(other.getByRole('status').first()).toContainText('新增')
  await laptop.goto('/#/library')
  await expect(laptop.locator('.entry-row')).toHaveCount(1)
  await expect(laptop.getByText('先简单（回复）')).toBeVisible()

  // 手机上删除，立即同步；笔记本同步后也删除。
  await phone.getByRole('link', { name: '词库' }).first().click()
  await phone.getByRole('link', { name: /取り急ぎ/ }).click()
  await phone.getByRole('button', { name: '删除这条表达' }).click()
  await phone.getByRole('button', { name: '确认删除' }).click()
  await expect(phone).toHaveURL(/#\/library$/)
  await phone.goto('/#/settings')
  await phone.getByRole('button', { name: '立即同步' }).click()
  await expect(phone.getByRole('region', { name: 'GitHub 同步' }).getByRole('status').first()).toContainText(/已保存到 GitHub|已是最新/)
  // 自动同步可能抢在点击之前完成，所以直接核对远端文件里的删除记录。
  await expect.poll(() => Object.keys(JSON.parse(remote.text).deleted.entries).length).toBe(1)

  await laptop.goto('/#/settings')
  await laptop.getByRole('button', { name: '立即同步' }).click()
  await expect(laptop.getByRole('region', { name: 'GitHub 同步' }).getByRole('status').first()).toContainText('删除 1')
  await laptop.goto('/#/library')
  await expect(laptop.locator('.entry-row')).toHaveCount(0)

  // 停止同步：本机令牌删除。
  await laptop.goto('/#/settings')
  await laptop.getByRole('button', { name: '停止同步' }).click()
  expect(await laptop.evaluate(() => localStorage.getItem('kotoba-github-sync'))).toBeNull()
})
