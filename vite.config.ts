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
        name: 'Kotoba OS — 日本語知識・学習管理システム',
        short_name: 'Kotoba OS',
        description: '个人日语知识积累与科学学习系统',
        lang: 'zh-CN',
        theme_color: '#f8f6f2',
        background_color: '#f8f6f2',
        display: 'standalone',
        start_url: './',
        icons: [
          { src: './icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: './icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: './icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        navigateFallback: 'index.html',
        importScripts: ['sw-legacy.js'],
        // 首次安装后立即接管页面，第一次下载的离线朗读引擎就能进入缓存。更新仍需用户确认。
        clientsClaim: true,
        globPatterns: ['**/*.{html,js,css,png,webmanifest}', 'dictionary/common-*.json'],
        globIgnores: ['morphology/**', 'tts/**', 'assets/piper.worker-*.js'],
        navigateFallbackDenylist: [/\/morphology\//, /\/tts\//],
        runtimeCaching: [{
          // 离线日语引擎与声音模型（约 120 MB）：首次使用时下载，之后从缓存读取。
          urlPattern: ({ sameOrigin, url }) => sameOrigin && /\/(?:assets\/(?:piper\.worker-[^/]+\.js|[^/]+\.wasm)|tts\/[^/]+\/[^/]+\.onnx(?:\.json)?)$/.test(url.pathname),
          handler: 'CacheFirst',
          options: { cacheName: 'kotoba-tts-engine', expiration: { maxEntries: 6 }, cacheableResponse: { statuses: [200] } },
        }, {
          urlPattern: ({ sameOrigin, url }) => sameOrigin && /\/morphology\/0\.1\.2\/(?:kuromoji\.js|dict\/[^/]+\.dat\.gz\.bin)$/.test(url.pathname),
          handler: 'CacheFirst',
          options: { cacheName: 'kotoba-morphology-0.1.2', cacheableResponse: { statuses: [200] } },
        }],
      },
    }),
  ],
})
