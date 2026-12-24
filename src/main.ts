import { createApp } from 'vue'
import { createRouter, createWebHashHistory } from 'vue-router'
import { clearChunkReloadFlag, reloadForMissingChunk, rememberVersion } from './pwa'
import App from './App.vue'
import Home from './views/Home.vue'
import { db } from './data/db'
import { guardDatabase, whenVisible } from './data/db-guard'
import { dropEmojiIcons, ensureDefaultScenes } from './data/scenes'
import { clearStoredApiKey, loadPreferences } from './data/settings'
import { startStore } from './store'
import { startAutoSync, syncConfig } from './sync-runner'
import './style.css'

const router = createRouter({
  history: createWebHashHistory(import.meta.env.BASE_URL),
  scrollBehavior(to, from, savedPosition) {
    if (savedPosition) return savedPosition
    if (to.path !== from.path) return { top: 0 }
  },
  routes: [
    { path: '/', component: Home },
    { path: '/add', component: () => import('./views/Add.vue') },
    { path: '/review', component: () => import('./views/Review.vue') },
    { path: '/dictation', component: () => import('./views/Dictation.vue') },
    { path: '/listen', component: () => import('./views/Listen.vue') },
    { path: '/library', component: () => import('./views/Library.vue') },
    { path: '/jlpt', component: () => import('./views/Jlpt.vue') },
    { path: '/scene/:id', component: () => import('./views/SceneView.vue') },
    { path: '/read/:id?', component: () => import('./views/Reader.vue') },
    { path: '/drill/:id', component: () => import('./views/Drill.vue') },
    { path: '/entry/:id', component: () => import('./views/EntryView.vue') },
    { path: '/scenes', component: () => import('./views/Scenes.vue') },
    { path: '/settings', component: () => import('./views/Settings.vue') },
    { path: '/inbox', component: () => import('./views/LegacyInbox.vue') },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

router.onError((error, to) => {
  if (/dynamically imported module|Importing a module script failed|Failed to fetch/i.test(String(error?.message ?? error))) reloadForMissingChunk(to.fullPath)
})
router.isReady().then(() => window.setTimeout(clearChunkReloadFlag, 10_000))
window.addEventListener('vite:preloadError', event => {
  if (reloadForMissingChunk()) event.preventDefault()
})

guardDatabase(db)

async function prepare() {
  try {
    clearStoredApiKey()
    // 旧版日语解释的缓存（ja-XX.json）已换成 word-XXX.json。
    void globalThis.caches?.delete('kotoba-lookup-ja-20261213').catch(() => undefined)
    // 已去掉的单词插图。
    void globalThis.caches?.delete('kotoba-pictures-20261224').catch(() => undefined)
    await loadPreferences()
    await ensureDefaultScenes()
    await dropEmojiIcons()
    const { dropEnglish, mergeClones } = await import('./data/entries')
    await dropEnglish()
    // 连着 GitHub 时，等同步拉到最新再合并（见 sync-runner.ts）。
    if (!syncConfig.value) await mergeClones()
  } catch { /* 读取失败时界面会显示错误说明 */ }
}
async function boot() {
  const prepared = prepare()
  // 数据库可能被其他页面占着，迟迟没有回应。最多等一会儿，界面一定要出来，不能白屏。
  // 自动更新会在后台重新加载：看不见时不读词库，回来再打开，不会先闪一下空词库。
  await Promise.race([prepared, whenVisible().then(() => new Promise(resolve => setTimeout(resolve, 2000)))])
  startStore()
  createApp(App).use(router).mount('#app')
  rememberVersion()
  void prepared.then(startAutoSync)
}
void boot()
