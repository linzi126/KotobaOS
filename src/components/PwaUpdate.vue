<script setup lang="ts">
import { onMounted, onScopeDispose, ref } from 'vue'
import { registerSW } from 'virtual:pwa-register'
import { noUnsavedInput, watchForUpdates } from '../pwa'

const available = ref(false)
const activated = ref(false)
const applying = ref(false)
const message = ref('')
let update: ReturnType<typeof registerSW> | undefined
let timer: ReturnType<typeof setTimeout> | undefined
let stopWatching: (() => void) | undefined

// 离开应用且没有未保存输入时，直接在后台完成更新。
function updateInBackground() {
  if (available.value && document.visibilityState === 'hidden' && noUnsavedInput()) void applyUpdate()
}

onMounted(() => {
  update = registerSW({
    onNeedRefresh() {
      available.value = true
      updateInBackground()
    },
    onRegisteredSW(_url, registration) {
      if (registration) stopWatching = watchForUpdates(registration, updateInBackground)
    },
    onNeedReload() {
      activated.value = true
      if (applying.value) window.location.reload()
      else available.value = true
    },
  })
})
onScopeDispose(() => {
  clearTimeout(timer)
  stopWatching?.()
})

async function applyUpdate() {
  if (applying.value || !update) return
  if (activated.value) {
    window.location.reload()
    return
  }
  applying.value = true
  message.value = ''
  try {
    await update()
    timer = setTimeout(() => {
      applying.value = false
      message.value = '更新还在等待，可以重试或稍后继续。'
    }, 12_000)
  } catch {
    applying.value = false
    message.value = '现在无法应用更新，请稍后重试。'
  }
}
</script>

<template>
  <section v-if="available" class="panel update-panel" aria-labelledby="pwa-update-title">
    <div>
      <h2 id="pwa-update-title">新版已就绪</h2>
      <p class="muted">保存正在编辑的内容，再刷新应用。离开应用且没有未保存的输入时，会自动完成更新。</p>
      <p v-if="message" role="status">{{ message }}</p>
    </div>
    <div class="page-actions">
      <button type="button" :disabled="applying" @click="applyUpdate">{{ applying ? '正在更新…' : '更新并刷新' }}</button>
      <button type="button" class="secondary" :disabled="applying" @click="available = false">稍后</button>
    </div>
  </section>
</template>

<style scoped>
.update-panel {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: .5rem 1rem;
  margin-bottom: 1rem;
}
.update-panel button { margin-top: 0; }
</style>
