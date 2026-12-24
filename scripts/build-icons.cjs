// 由 design/icon.svg 生成各尺寸图标：node scripts/build-icons.cjs（需要 Playwright 的 Chromium）
const { chromium } = require('@playwright/test')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')

const svg = readFileSync(resolve(__dirname, '../design/icon.svg'), 'utf8')
const files = [['kotoba-pocket-icon-512.png', 512], ['kotoba-pocket-icon-192.png', 192], ['kotoba-pocket-icon-maskable.png', 512], ['kotoba-pocket-apple-touch.png', 180]]
;(async () => {
  const browser = await chromium.launch({ executablePath: process.env.KOTOBA_CHROMIUM || undefined })
  for (const [file, size] of files) {
    const page = await browser.newPage({ viewport: { width: size, height: size } })
    await page.setContent(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`)
    await page.screenshot({ path: resolve(__dirname, '../public', file) })
    await page.close()
  }
  await browser.close()
})()
