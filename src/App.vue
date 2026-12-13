<template>
  <a class="skip" href="#main-content" @click.prevent="focusMain">跳到主要内容</a>
  <div class="app-shell">
    <header class="site-header">
      <RouterLink class="brand" to="/">
        <img :src="logo" width="42" height="42" alt="">
        <span>Kotoba<span class="brand-os"> OS</span></span>
      </RouterLink>
      <nav aria-label="主导航">
        <RouterLink v-for="item in navigation" :key="item.to" :to="item.to">
          <InterfaceIcon :name="item.icon" /><span>{{ item.label }}</span>
        </RouterLink>
      </nav>
      <button class="theme-switch" type="button" @click="cycleTheme">
        <InterfaceIcon name="sun" /><span>主题 · {{ themeLabels[theme] }}</span>
      </button>
    </header>
    <main id="main-content" class="frame" tabindex="-1"><RouterView /></main>
  </div>
</template>

<script setup lang="ts">
import { ref, watchEffect } from 'vue'
import InterfaceIcon from './components/InterfaceIcon.vue'

const logo = import.meta.env.BASE_URL + 'icon-192.png'
const navigation = [
  { to: '/', label: '首页', icon: 'home' },
  { to: '/inbox', label: '收件箱', icon: 'inbox' },
  { to: '/library', label: '知识库', icon: 'books' },
  { to: '/scenes', label: '场景', icon: 'compass' },
  { to: '/study', label: '学习', icon: 'study' },
  { to: '/analytics', label: '统计', icon: 'chart' },
  { to: '/backup', label: '备份', icon: 'backup' },
] as const

const themeLabels = { system: '跟随系统', light: '浅色', dark: '深色' }
type Theme = keyof typeof themeLabels
const themes: Theme[] = ['system', 'light', 'dark']
function savedTheme(): Theme {
  try {
    const value = localStorage.getItem('kotoba-theme')
    return value === 'light' || value === 'dark' ? value : 'system'
  } catch { return 'system' }
}
const theme = ref(savedTheme())
watchEffect(() => { document.documentElement.dataset.theme = theme.value })
function cycleTheme() {
  theme.value = themes[(themes.indexOf(theme.value) + 1) % themes.length]
  try { localStorage.setItem('kotoba-theme', theme.value) } catch { /* Keep the current session theme. */ }
}
function focusMain() {
  document.getElementById('main-content')?.focus()
}
</script>
