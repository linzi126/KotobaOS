import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { createRouter, createWebHashHistory } from 'vue-router'
import { clearChunkReloadFlag, reloadForMissingChunk, rememberVersion } from './pwa'
import App from './App.vue'
import Home from './views/Home.vue'
import Backup from './views/Backup.vue'
import './style.css'

const router = createRouter({
  history: createWebHashHistory(import.meta.env.BASE_URL),
  scrollBehavior(to, from, savedPosition) {
    if (savedPosition) return savedPosition
    if (to.path !== from.path) return { top: 0 }
  },
  routes: [
    { path: '/', component: Home },
    { path: '/inbox', component: () => import('./views/Inbox.vue') },
    { path: '/inbox/:id', component: () => import('./views/Organize.vue') },
    { path: '/library', component: () => import('./views/Library.vue') },
    { path: '/scenes', component: () => import('./views/Library.vue'), props: { scene: true } },
    { path: '/study', component: () => import('./views/Study.vue') },
    { path: '/practice', component: () => import('./views/Practice.vue') },
    { path: '/dictation', component: () => import('./views/Study.vue'), props: { listening: true } },
    { path: '/dictation/modes', component: () => import('./views/Practice.vue') },
    { path: '/exercise/:id', component: () => import('./views/CustomPractice.vue') },
    { path: '/analytics', component: () => import('./views/Analytics.vue') },
    { path: '/mistakes', component: () => import('./views/Mistakes.vue') },
    { path: '/backup', component: Backup },
    { path: '/updates', component: () => import('./views/UpdateCenter.vue') },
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

createApp(App).use(createPinia()).use(router).mount('#app')
rememberVersion()
