import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: './',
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
        globPatterns: ['**/*.{html,js,css,png,webmanifest}', 'dictionary/common-*.json'],
        globIgnores: ['morphology/**'],
        navigateFallbackDenylist: [/\/morphology\//],
        runtimeCaching: [{
          urlPattern: ({ sameOrigin, url }) => sameOrigin && /\/morphology\/0\.1\.2\/(?:kuromoji\.js|dict\/[^/]+\.dat\.gz\.bin)$/.test(url.pathname),
          handler: 'CacheFirst',
          options: { cacheName: 'kotoba-morphology-0.1.2', cacheableResponse: { statuses: [200] } },
        }],
      },
    }),
  ],
})
