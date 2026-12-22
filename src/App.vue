<template>
  <a class="skip" href="#main" @click.prevent="focusMain">跳到主要内容</a>
  <div class="shell">
    <header class="topbar">
      <RouterLink class="brand" to="/"><img :src="logo" width="30" height="30" alt=""><span>益語<small>场景日语</small></span></RouterLink>
      <RouterLink class="add-button" to="/add" aria-label="收录新表达">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg><span class="add-label">收录</span>
      </RouterLink>
      <nav class="tabs" aria-label="主导航">
        <RouterLink v-for="tab in tabs" :key="tab.to" :to="tab.to" class="tab" :class="{ active: isActive(tab.to) }"
          :aria-current="isActive(tab.to) ? 'page' : undefined">
          <svg class="tab-icon" viewBox="0 0 24 24" aria-hidden="true"><path :d="tab.icon" /></svg><span>{{ tab.label }}</span>
          <span v-if="tab.to === '/review' && dueCount" class="badge" :aria-label="dueCount + ' 条待复习'">{{ dueCount > 99 ? '99+' : dueCount }}</span>
        </RouterLink>
      </nav>
      <select class="theme-choice" aria-label="切换主题" title="按时间模式每天 7 点切换浅色，19 点切换深色" :value="theme" @change="setTheme(($event.target as HTMLSelectElement).value as Theme)">
        <option v-for="(label, key) in themeLabels" :key="key" :value="key">{{ label }}</option>
      </select>
    </header>
    <main id="main" ref="main" tabindex="-1">
      <PwaUpdate /><UpdateNotice />
      <p v-if="loadError" class="notice error" role="alert">{{ loadError }}</p>
      <RouterView :key="route.path" />
    </main>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watchEffect } from 'vue'
import { useRoute } from 'vue-router'
import PwaUpdate from './components/PwaUpdate.vue'
import UpdateNotice from './components/UpdateNotice.vue'
import { isDue } from './data/srs'
import { entries, loadError, now } from './store'
import { theme, themeLabels, setTheme, type Theme } from './theme'

const logo = import.meta.env.BASE_URL + 'yigo-icon-192.png'
const route = useRoute()
const main = ref<HTMLElement>()
const tabs = [
  { to: '/', label: '场景', icon: 'M9 4 3 6.5v13.5l6-2.5 6 2.5 6-2.5V4.5L15 7 9 4Zm0 0v13.5M15 7v13.5' },
  { to: '/read?tab=featured', label: '读物', icon: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14' },
  { to: '/review', label: '复习', icon: 'M20 11a8 8 0 0 0-14.3-4.9L4 8m0-4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16m0 4v-4h-4' },
  { to: '/library', label: '词库', icon: 'M5 19V5.5A1.5 1.5 0 0 1 6.5 4H19v13H6.5A1.5 1.5 0 0 0 5 18.5 1.5 1.5 0 0 0 6.5 20H19M9 8h6' },
  { to: '/settings', label: '设置', icon: 'M4 7h9m4 0h3M4 17h3m4 0h9M15 5v4M9 15v4' },
]
const owners: Record<string, string> = { scene: '/', drill: '/', read: '/read?tab=featured', scenes: '/', entry: '/library', jlpt: '/library', inbox: '/settings' }
function isActive(path: string) {
  const first = route.path.split('/')[1] ?? ''
  return (owners[first] ?? '/' + first) === path
}
const dueCount = computed(() => entries.value.filter(entry => isDue(entry, now.value)).length)
function focusMain() { main.value?.focus() }
watchEffect(() => {
  const hour = now.value.getHours()
  document.documentElement.dataset.theme = theme.value === 'auto'
    ? (hour >= 7 && hour < 19 ? 'light' : 'dark')
    : theme.value
})
</script>
