<template>
  <a class="skip" href="#main-content" @click.prevent="focusMain">跳到主要内容</a>
  <div class="app-shell">
    <header class="site-header">
      <RouterLink class="brand" to="/">
        <img :src="logo" width="42" height="42" alt="">
        <span>Kotoba<span class="brand-os"> OS</span></span>
      </RouterLink>
      <nav class="desktop-nav" aria-label="主导航">
        <RouterLink v-for="item in navigation" :key="item.to" :to="item.to">
          <InterfaceIcon :name="item.icon" /><span>{{ item.label }}</span>
        </RouterLink>
        <button type="button" class="desktop-more" aria-haspopup="dialog" aria-controls="mobile-more" :aria-expanded="moreOpen" @click="openMore">
          <InterfaceIcon name="more" /><span>更多</span>
        </button>
      </nav>
      <RouterLink class="version-link" to="/updates"><InterfaceIcon name="update" /><span>版本更新</span></RouterLink>
      <button class="theme-switch" type="button" @click="cycleTheme">
        <InterfaceIcon name="sun" /><span>主题 · {{ themeLabels[theme] }}</span>
      </button>
    </header>
    <nav class="mobile-nav" aria-label="底部导航">
      <RouterLink v-for="item in mobileTabs" :key="item.to" class="mobile-tab" :to="item.to"
        :class="{ 'tab-current': currentTab === item.to }"
        :aria-current="currentTab === item.to ? route.path === item.to ? 'page' : 'location' : undefined">
        <span class="tab-icon"><InterfaceIcon :name="item.icon" /></span><span>{{ item.label }}</span>
      </RouterLink>
      <button type="button" class="mobile-tab" :class="{ 'tab-current': currentTab === 'more' || moreOpen }"
        aria-haspopup="dialog" aria-controls="mobile-more" :aria-expanded="moreOpen" @click="openMore">
        <span class="tab-icon"><InterfaceIcon name="more" /></span><span>更多</span>
      </button>
    </nav>
    <dialog id="mobile-more" ref="morePanel" class="mobile-sheet" aria-labelledby="mobile-more-title"
      @click.self="closeMore" @close="moreOpen = false">
      <div class="sheet-content">
        <div class="sheet-grip" aria-hidden="true" @pointerdown="startSheetDrag" @pointerup="endSheetDrag" @pointercancel="dragStart = undefined">
          <span class="sheet-handle"></span>
        </div>
        <header class="sheet-heading">
          <h2 id="mobile-more-title">更多功能</h2>
          <button type="button" class="sheet-close" aria-label="关闭更多功能" autofocus @click="closeMore">
            <InterfaceIcon name="close" />
          </button>
        </header>
        <div class="sheet-grid">
          <RouterLink v-for="item in moreLinks" :key="item.to" :to="item.to" @click="closeMore">
            <span class="sheet-icon"><InterfaceIcon :name="item.icon" /></span>
            <span>{{ item.label }}</span>
          </RouterLink>
        </div>
      </div>
    </dialog>
    <main id="main-content" class="frame" tabindex="-1">
      <PwaUpdate /><UpdateNotice />
      <RouterView :key="route.path === '/study' || route.path === '/dictation' ? route.path : undefined" />
    </main>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onScopeDispose, ref, watch, watchEffect } from 'vue'
import { useRoute } from 'vue-router'
import InterfaceIcon from './components/InterfaceIcon.vue'
import PwaUpdate from './components/PwaUpdate.vue'
import UpdateNotice from './components/UpdateNotice.vue'

const logo = import.meta.env.BASE_URL + 'icon-192.png'
const navigation = [
  { to: '/', label: '首页', icon: 'home' },
  { to: '/library', label: '知识库', icon: 'books' },
  { to: '/study', label: '学习', icon: 'study' },
] as const

const route = useRoute()
const mobileTabs = navigation
const moreLinks = [
  { to: '/inbox', label: '收件箱', icon: 'inbox' },
  { to: '/scenes', label: '场景', icon: 'compass' },
  { to: '/analytics', label: '统计', icon: 'chart' },
  { to: '/backup', label: '备份', icon: 'backup' },
  { to: '/practice', label: '专项练习', icon: 'study' },
  { to: '/mistakes', label: '错题', icon: 'retry' },
  { to: '/updates', label: '版本更新', icon: 'update' },
] as const
const currentTab = computed(() => {
  const path = route.path
  if (path === '/practice' || path.startsWith('/dictation') || path === '/mistakes' || path.startsWith('/exercise/')) return '/study'
  return mobileTabs.some(tab => tab.to === path) ? path : 'more'
})
const morePanel = ref<HTMLDialogElement>()
const moreOpen = ref(false)
let dragStart: number | undefined

function startSheetDrag(event: PointerEvent) {
  if (!event.isPrimary || event.button !== 0) return
  dragStart = event.clientY
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}

function endSheetDrag(event: PointerEvent) {
  if (dragStart !== undefined && event.clientY - dragStart >= 44) closeMore()
  dragStart = undefined
}

function openMore() {
  if (!morePanel.value || morePanel.value.open) return
  morePanel.value.showModal()
  moreOpen.value = true
}

function closeMore() {
  morePanel.value?.close()
  moreOpen.value = false
}

function closeOnDesktop(event: MediaQueryListEvent) {
  if (!event.matches) closeMore()
}

const mobile = window.matchMedia('(max-width: 800px)')
onMounted(() => mobile.addEventListener('change', closeOnDesktop))
onScopeDispose(() => mobile.removeEventListener('change', closeOnDesktop))
watch(() => route.fullPath, closeMore)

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
