<template>
  <a class="skip" href="#main" @click.prevent="focusMain">跳到主要内容</a>
  <div class="shell" :class="{ inner: route.path !== '/' && section !== 'settings' }">
    <header class="topbar">
      <RouterLink class="brand" to="/"><img :src="logo" width="30" height="30" alt=""><span lang="ja">ことば帖</span></RouterLink>
      <nav class="tabs" aria-label="主导航">
        <RouterLink v-for="tab in tabs" :key="tab.to" :to="tab.to" class="tab" :class="[tab.tone && 'tone-' + tab.tone, { active: isActive(tab.to), add: tab.to === '/add' }]"
          :aria-label="tab.to === '/add' ? '收录新表达' : undefined"
          :aria-current="isActive(tab.to) ? 'page' : undefined">
          <AppIcon :name="tab.icon" /><span class="tab-label">{{ tab.label }}</span>
          <span v-if="tab.to === '/review' && dueCount" class="badge" :aria-label="dueCount + ' 条待复习'">{{ dueCount > 99 ? '99+' : dueCount }}</span>
        </RouterLink>
      </nav>
      <RouterLink class="tab to-settings" to="/settings" :class="{ active: isActive('/settings') }" :aria-current="isActive('/settings') ? 'page' : undefined">
        <AppIcon name="sliders" /><span>设置</span>
      </RouterLink>
    </header>
    <main id="main" ref="main" tabindex="-1" :data-section="section">
      <PwaUpdate /><UpdateNotice /><SyncPrompt />
      <p v-if="loadError" class="notice error" role="alert">{{ loadError }}</p>
      <div v-else-if="dbBlocked" class="notice error stay" role="alert">
        <p>词库暂时没有回应，多半是被后台的另一个ことば帖页面占着。正在让它放开，好了会自动继续，数据没有丢。过一分钟还不行，请重启手机再打开。不要清除网站数据。</p>
        <button type="button" @click="reopen">重新打开</button>
      </div>
      <RouterView :key="route.path" />
    </main>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watchEffect } from 'vue'
import { useRoute } from 'vue-router'
import AppIcon, { type IconName } from './components/AppIcon.vue'
import PwaUpdate from './components/PwaUpdate.vue'
import SyncPrompt from './components/SyncPrompt.vue'
import UpdateNotice from './components/UpdateNotice.vue'
import { dbBlocked } from './data/db-guard'
import { isDue } from './data/srs'
import { entries, loadError, now } from './store'
import { theme } from './theme'

const logo = import.meta.env.BASE_URL + 'kotoba-pocket-icon-192.png'
const route = useRoute()
const main = ref<HTMLElement>()
const reopen = () => window.location.reload()
const tabs: { to: string; label: string; icon: IconName; tone?: string }[] = [
  { to: '/', label: '场景', icon: 'map', tone: 'blue' },
  { to: '/read?tab=featured', label: '读物', icon: 'book', tone: 'green' },
  { to: '/add', label: '收录', icon: 'plus' },
  { to: '/review', label: '复习', icon: 'review', tone: 'coral' },
  { to: '/library', label: '词库', icon: 'library', tone: 'amber' },
]
const owners: Record<string, string> = { scene: '/', drill: '/', dictation: '/review', read: '/read?tab=featured', scenes: '/', entry: '/library', jlpt: '/library', listen: '/library', inbox: '/settings' }
const owner = computed(() => {
  const first = route.path.split('/')[1] ?? ''
  return owners[first] ?? '/' + first
})
const isActive = (path: string) => owner.value === path
// 板块颜色：场景和收录蓝、读物绿、复习红、词库黄。
const section = computed(() => /^\/(\w*)/u.exec(owner.value)?.[1] || 'home')
const dueCount = computed(() => entries.value.filter(entry => isDue(entry, now.value)).length)
function focusMain() { main.value?.focus() }
watchEffect(() => {
  const hour = now.value.getHours()
  document.documentElement.dataset.theme = theme.value === 'auto'
    ? (hour >= 7 && hour < 19 ? 'light' : 'dark')
    : theme.value
  // 手机状态栏跟着界面底色走。
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue('--bg').trim())
})
</script>
