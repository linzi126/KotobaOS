import { expect, test, type BrowserContext } from '@playwright/test'
import { createHash } from 'node:crypto'

const service = process.env.VITE_GITHUB_SYNC_URL?.replace(/\/+$/u, '')

test('项目同步使用固定路径，先确认公开，再登录和跨设备同步', async ({ browser, context, baseURL }) => {
  test.skip(!service, '需要用 VITE_GITHUB_SYNC_URL 构建以启用登录入口。')
  const origin = new URL(baseURL!).origin
  const headers = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS' }
  let sha = ''
  let content = ''
  let logins = 0
  let uploads = 0
  let stopped = false

  async function device(deviceContext: BrowserContext, letter: string) {
    const session = letter.repeat(43)
    await deviceContext.route(service + '/**', async route => {
      const request = route.request()
      const url = new URL(request.url())
      const json = (value: unknown, status = 200) => route.fulfill({ status, headers, json: value })
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
      if (url.pathname === '/auth/start') {
        logins++
        expect(url.searchParams.get('challenge')).toMatch(/^[\w-]{43}$/u)
        return route.fulfill({ status: 303, headers: { Location: origin + '/#/settings?github_login=' + 'h'.repeat(43) } })
      }
      if (url.pathname === '/v1/exchange') {
        expect(request.postDataJSON()).toEqual({ code: 'h'.repeat(43), verifier: expect.stringMatching(/^[\w-]{43}$/u) })
        return json({ token: session, repo: 'linzi126/KotobaOS', branch: 'KotobaApp', path: 'kotoba-sync.json' })
      }
      expect(request.headers().authorization).toBe('Bearer ' + session)
      if (url.pathname === '/v1/file' && request.method() === 'PUT') {
        const body = request.postDataJSON()
        expect(body.branch).toBeUndefined()
        expect(body.repo).toBeUndefined()
        content = body.content
        sha = createHash('sha1').update(content).digest('hex')
        uploads++
        return json({ content: { sha } }, 201)
      }
      if (url.pathname === '/v1/file') return content ? json({ sha, content, encoding: 'base64' }) : json({}, 404)
      expect(url.pathname).toBe('/v1/session')
      expect(request.method()).toBe('DELETE')
      stopped = true
      return route.fulfill({ status: 204, headers })
    })
    return deviceContext.newPage()
  }
  const phone = await device(context, 'a')
  await phone.setViewportSize({ width: 390, height: 844 })
  await phone.goto('/#/add?mode=manual')
  await phone.getByLabel('日语 *').fill('集合')
  await phone.getByLabel('中文意思').fill('集合')
  await phone.getByRole('button', { name: '保存', exact: true }).click()
  await expect(phone.getByText('已收录「集合」')).toBeVisible()
  await phone.goto('/#/settings')
  await phone.getByRole('button', { name: '同步到 GitHub', exact: true }).click()
  await expect(phone.getByRole('region', { name: '确认公开同步' })).toContainText('任何人都能查看')
  expect(logins).toBe(0)
  expect(uploads).toBe(0)
  await phone.getByRole('button', { name: '同意公开并登录 GitHub' }).click()
  await expect(phone).not.toHaveURL(/github_login=/)
  await expect(phone.getByText('同步管理', { exact: true })).toBeVisible()
  await expect(phone.getByLabel('访问令牌')).toHaveCount(0)
  await expect(phone.getByRole('button', { name: '复制同步链接' })).toHaveCount(0)
  await expect.poll(() => uploads).toBe(1)
  const body = Buffer.from(content, 'base64').toString('utf8')
  expect(JSON.parse(body).backup.entries[0].text).toBe('集合')
  expect(body).not.toContain('a'.repeat(43))

  const secondContext = await browser.newContext({ baseURL })
  try {
    const laptop = await device(secondContext, 'c')
    await laptop.goto('/#/settings')
    await laptop.getByRole('button', { name: '同步到 GitHub', exact: true }).click()
    await laptop.getByRole('button', { name: '同意公开并登录 GitHub' }).click()
    await expect(laptop.getByRole('region', { name: 'GitHub 同步' }).getByRole('status').first()).toContainText('新增 1')
    await laptop.goto('/#/library')
    await expect(laptop.locator('.entry-row')).toContainText('集合')
    expect(JSON.parse(Buffer.from(content, 'base64').toString('utf8')).backup.entries).toHaveLength(1)
  } finally { await secondContext.close() }

  await phone.getByText('同步管理', { exact: true }).click()
  await phone.getByRole('button', { name: '停止同步' }).click()
  await expect.poll(() => stopped).toBe(true)
})
