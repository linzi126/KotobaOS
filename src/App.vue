<template>
  <a class="skip" href="#main" @click.prevent="focusMain">跳到主要内容</a>
  <header class="topbar">
    <RouterLink class="brand" to="/"><img :src="logo" width="32" height="32" alt=""><span>Kotoba</span></RouterLink>
    <nav class="tabs" aria-label="主导航">
      <RouterLink v-for="tab in tabs" :key="tab.to" :to="tab.to" class="tab" :class="{ active: isActive(tab.to) }"
        :aria-current="isActive(tab.to) ? 'page' : undefined">
        <span class="tab-icon" aria-hidden="true">{{ tab.icon }}</span><span>{{ tab.label }}</span>
        <span v-if="tab.to === '/review' && dueCount" class="badge" :aria-label="dueCount + ' 条待复习'">{{ dueCount > 99 ? '99+' : dueCount }}</span>
      </RouterLink>
    </nav>
    <RouterLink class="add-button" to="/add" aria-label="收录新表达"><span aria-hidden="true">＋</span><span class="add-label">收录</span></RouterLink>
  </header>
  <main id="main" ref="main" tabindex="-1">
    <PwaUpdate /><UpdateNotice />
    <p v-if="loadError" class="notice error" role="alert">{{ loadError }}</p>
    <RouterView :key="route.path" />
  </main>
</template>

<script setup lang="ts">
import { computed, ref, watchEffect } from 'vue'
import { useRoute } from 'vue-router'
import PwaUpdate from './components/PwaUpdate.vue'
import UpdateNotice from './components/UpdateNotice.vue'
import { isDue } from './data/srs'
import { entries, loadError, now } from './store'
import { theme } from './theme'

const logo = import.meta.env.BASE_URL + 'icon-192.png'
const route = useRoute()
const main = ref<HTMLElement>()
const tabs = [
  { to: '/', label: '场景', icon: '🗺️' },
  { to: '/review', label: '复习', icon: '🔁' },
  { to: '/library', label: '词库', icon: '📚' },
  { to: '/settings', label: '设置', icon: '⚙️' },
]
const owners: Record<string, string> = { scene: '/', drill: '/', scenes: '/', entry: '/library', jlpt: '/library', inbox: '/settings' }
function isActive(path: string) {
  const first = route.path.split('/')[1] ?? ''
  return (owners[first] ?? '/' + first) === path
}
const dueCount = computed(() => entries.value.filter(entry => isDue(entry, now.value)).length)
function focusMain() { main.value?.focus() }
watchEffect(() => { document.documentElement.dataset.theme = theme.value })
</script>
