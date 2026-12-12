<template>
  <a class="skip" href="#main-content" @click.prevent="focusMain">跳到主要内容</a>
  <header class="site-header">
    <div class="frame topbar">
      <RouterLink class="brand" to="/">
        <span class="brand-mark" aria-hidden="true">言</span>
        Kotoba OS
      </RouterLink>
      <nav aria-label="主导航">
        <RouterLink to="/">首页</RouterLink>
        <RouterLink to="/inbox">收件箱</RouterLink>
        <RouterLink to="/library">知识库</RouterLink>
        <RouterLink to="/scenes">场景</RouterLink>
        <RouterLink to="/study">学习</RouterLink>
        <RouterLink to="/analytics">统计</RouterLink>
        <RouterLink to="/backup">备份</RouterLink>
      </nav>
      <button class="theme-switch" type="button" @click="cycleTheme">主题 · {{ themeLabels[theme] }}</button>
    </div>
  </header>
  <main id="main-content" class="frame" tabindex="-1"><RouterView /></main>
</template>

<script setup lang="ts">
import { ref, watchEffect } from 'vue'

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
