import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { readFile } from 'node:fs/promises'
import { resolve, sep, extname } from 'node:path'
import { once } from 'node:events'
import { expect, test } from '@playwright/test'

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png',
}

test('ことば帖的安装名称和图标可离线读取', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(page).toHaveTitle('ことば帖')
  await expect(page.getByRole('link', { name: /ことば帖/ })).toBeVisible()
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
  await context.setOffline(true)
  await page.reload()
  const assets = await page.evaluate(async () => {
    const manifestUrl = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')!.href
    const shortcut = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]')!
    const manifest: { short_name: string; start_url: string; icons: { src: string; purpose?: string }[] } =
      await (await fetch(manifestUrl)).json()
    const sizes = await Promise.all([...manifest.icons.map(icon => new URL(icon.src, manifestUrl).href), shortcut.href]
      .map(async url => {
        const bitmap = await createImageBitmap(await (await fetch(url)).blob())
        const size = [bitmap.width, bitmap.height]
        bitmap.close()
        return size
      }))
    return { name: manifest.short_name, start: manifest.start_url, purposes: manifest.icons.map(icon => icon.purpose || 'any'), sizes }
  })
  expect(assets).toEqual({
    name: 'ことば帖', start: './', purposes: ['any', 'any', 'maskable'],
    sizes: [[192, 192], [512, 512], [512, 512], [180, 180]],
  })
})

for (const reopened of [true, false]) test('PWA 更新等待确认，刷新后离线保留词库' + (reopened ? '' : '（第一次打开后马上更新）'), async ({ browser }) => {
  test.setTimeout(90_000)
  const root = resolve('dist')
  const prefix = '/KotobaOS/'
  const worker = await readFile(resolve(root, 'sw.js'), 'utf8')
  const html = await readFile(resolve(root, 'index.html'), 'utf8')
  // Serve a second revision of the production precache manifest under the same scope.
  const revision = /url:"index\.html",revision:"[^"]+"/u
  expect(worker).toMatch(revision)
  let next = false
  const server = createServer(async (request, response) => {
    const url = new URL(request.url || '/', 'http://localhost')
    const relative = url.pathname.startsWith(prefix) ? url.pathname.slice(prefix.length) || 'index.html' : '../'
    const path = resolve(root, relative)
    if (!path.startsWith(root + sep)) {
      response.writeHead(404).end()
      return
    }
    try {
      const data = relative === 'sw.js' && next ? worker.replace(revision, 'url:"index.html",revision:"test-next-release"')
        : relative === 'index.html' && next ? html.replace('</head>', '<meta name="test-release" content="next"></head>')
        : await readFile(path)
      response.writeHead(200, { 'Content-Type': types[extname(path)] || 'application/octet-stream', 'Cache-Control': 'no-store' }).end(data)
    } catch { response.writeHead(404).end() }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
  const context = await browser.newContext()
  try {
    const page = await context.newPage()
    await page.goto(origin + prefix)
    await page.goto(origin + prefix + '#/add?mode=manual')
    await page.getByLabel('日语 *').fill('更新前に保存した表現')
    await page.getByRole('button', { name: '保存', exact: true }).click()
    await expect(page.getByText('已收录「更新前に保存した表現」')).toBeVisible()
    await page.evaluate(() => navigator.serviceWorker.ready)
    if (reopened) await page.reload()
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
    if (reopened) await context.setOffline(true)
    await page.getByRole('link', { name: /词库/ }).click()
    await expect(page.locator('.entry-list')).toContainText('更新前に保存した表現')
    await context.setOffline(false)
    next = true
    await page.evaluate(async () => { await (await navigator.serviceWorker.ready).update() })
    await expect(page.getByRole('heading', { name: '新版已就绪' })).toBeVisible({ timeout: 20_000 })
    await expect(page.locator('meta[name="test-release"]')).toHaveCount(0)
    await expect(page.locator('.entry-list')).toContainText('更新前に保存した表現')
    await page.getByRole('button', { name: '更新并刷新' }).click()
    await expect(page.locator('meta[name="test-release"]')).toHaveAttribute('content', 'next', { timeout: 20_000 })
    await expect(page.locator('.entry-list')).toContainText('更新前に保存した表現')
    await context.setOffline(true)
    await page.reload()
    await expect(page.locator('meta[name="test-release"]')).toHaveAttribute('content', 'next')
    await expect(page.locator('.entry-list')).toContainText('更新前に保存した表現')
  } finally {
    await context.close()
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
})
