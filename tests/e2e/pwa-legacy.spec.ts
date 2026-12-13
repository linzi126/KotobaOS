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

test('只有旧版页面打开时，新版不再等待，直接接管', async ({ browser }) => {
  test.setTimeout(90_000)
  const root = resolve('dist')
  const prefix = '/KotobaOS/'
  const worker = await readFile(resolve(root, 'sw.js'), 'utf8')
  const revision = /url:"index\.html",revision:"[^"]+"/u
  expect(worker).toMatch(revision)
  expect(worker).toContain('sw-legacy.js')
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
      const data = relative === 'sw.js' && next ? worker.replace(revision, 'url:"index.html",revision:"test-legacy-release"') : await readFile(path)
      response.writeHead(200, { 'Content-Type': types[extname(path)] || 'application/octet-stream', 'Cache-Control': 'no-store' }).end(data)
    } catch { response.writeHead(404).end() }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
  const context = await browser.newContext()
  try {
    // 模拟早期版本：页面不回应新版 Service Worker 的询问（早期版本没有这段代码）。
    await context.addInitScript(() => {
      const listen = ServiceWorkerContainer.prototype.addEventListener
      ServiceWorkerContainer.prototype.addEventListener = function (this: ServiceWorkerContainer, type: string, ...rest: unknown[]) {
        if (type === 'message') return
        return (listen as (...args: unknown[]) => void).call(this, type, ...rest)
      } as typeof listen
      ;(window as unknown as { changes: number }).changes = 0
      navigator.serviceWorker.addEventListener('controllerchange', () => { (window as unknown as { changes: number }).changes++ })
    })
    const page = await context.newPage()
    await page.goto(origin + prefix)
    await page.evaluate(() => navigator.serviceWorker.ready)
    await page.reload()
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
    next = true
    await page.evaluate(async () => { await (await navigator.serviceWorker.ready).update() })
    await page.waitForFunction(() => (window as unknown as { changes: number }).changes > 0, undefined, { timeout: 20_000 })
    const state = await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready
      const keys = await Promise.all((await caches.keys()).map(async name => (await (await caches.open(name)).keys()).map(r => r.url)))
      return { waiting: Boolean(registration.waiting), newRevision: keys.flat().some(url => url.includes('test-legacy-release')) }
    })
    expect(state).toEqual({ waiting: false, newRevision: true })
  } finally {
    await context.close()
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
})
