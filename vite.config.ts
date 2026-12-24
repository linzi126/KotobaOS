import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'
import { execSync } from 'node:child_process'

function buildVersion() {
  const sha = process.env.GITHUB_SHA?.slice(0, 7) || (() => {
    try { return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() }
    catch { return 'dev' }
  })()
  return sha + '-' + new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')
}

export default defineConfig({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(buildVersion()),
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
  },
  plugins: [
    vue(),
    VitePWA({
      manifest: {
        name: 'ことば帖',
        short_name: 'ことば帖',
        description: '按场景收集、复习和调用日语表达',
        lang: 'zh-CN',
        theme_color: '#f4f6fd',
        background_color: '#f4f6fd',
        display: 'standalone',
        // 改名或换图标时不要改 start_url，也不要加 id：手机靠它认出是同一个已安装的应用。
        start_url: './',
        icons: [
          { src: './kotoba-pocket-icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: './kotoba-pocket-icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: './kotoba-pocket-icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        navigateFallback: 'index.html',
        importScripts: ['sw-legacy.js'],
        clientsClaim: true,
        globPatterns: ['**/*.{html,js,css,png,webmanifest}', 'dictionary/common-*.json', 'jlpt/jlpt-*.json', 'jlpt-deck/n*.json', 'lookup/index.json'],
        globIgnores: ['morphology/**'],
        navigateFallbackDenylist: [/\/morphology\//],
        // 分词词典较大，首次推测读音时下载，之后离线可用。
        runtimeCaching: [{
          // 插图共约 3.6 MB，看到哪张下载哪张，之后离线可用。
          urlPattern: ({ sameOrigin, url }) => sameOrigin && /\/pictures\/[\da-f-]+\.webp$/.test(url.pathname),
          handler: 'CacheFirst',
          options: { cacheName: 'kotoba-pictures-20261224', cacheableResponse: { statuses: [200] } },
        }, {
          // 完整词表和解释分桶较多（共约 31 MB），查到哪个下载哪个，之后离线可用。
          // 文件名不带哈希：改数据格式时同时改文件名和缓存名。
          urlPattern: ({ sameOrigin, url }) => sameOrigin && /\/lookup\/(?:word-\d{3}|full-\d{2})\.json$/.test(url.pathname),
          handler: 'CacheFirst',
          options: { cacheName: 'kotoba-lookup-20261214', cacheableResponse: { statuses: [200] } },
        }, {
          urlPattern: ({ sameOrigin, url }) => sameOrigin && /\/morphology\/0\.1\.2\/(?:kuromoji\.js|dict\/[^/]+\.dat\.gz\.bin)$/.test(url.pathname),
          handler: 'CacheFirst',
          options: { cacheName: 'kotoba-morphology-0.1.2', cacheableResponse: { statuses: [200] } },
        }],
      },
    }),
  ],
})
