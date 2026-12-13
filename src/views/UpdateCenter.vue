<script setup lang="ts">
import { ref } from 'vue'
import { formatTime } from '../data/app-update'
import {
  appVersion, applyUpdate, autoUpdate, buildTime, checkForUpdates, currentNotes, lastChecked, setAutoUpdate,
  updateApplying, updateAvailable, updateChecking, updateMessage, updateSupported, type CheckResult,
} from '../pwa'

const result = ref('')
const messages: Record<CheckResult, string> = {
  available: '发现新版本，已下载完成，可以立即更新。',
  latest: '已是最新版本。',
  offline: '当前离线，联网后再检查。',
  unsupported: '当前环境未启用离线应用（Service Worker），无法检查更新。',
  failed: '检查失败，请稍后重试。',
}

async function check() {
  result.value = ''
  result.value = messages[await checkForUpdates()]
}
</script>

<template>
  <div class="page-heading"><h1>版本更新</h1><p class="muted">查看当前版本，检查并安装新版本。学习数据保存在本机，更新不会清除数据。</p></div>
  <div class="update-grid">
    <section class="panel" aria-labelledby="version-title">
      <h2 id="version-title">当前版本</h2>
      <dl class="version-facts">
        <div><dt>版本号</dt><dd data-testid="app-version">{{ appVersion }}</dd></div>
        <div><dt>构建时间</dt><dd>{{ formatTime(buildTime) }}</dd></div>
        <div><dt>上次检查</dt><dd data-testid="last-checked">{{ formatTime(lastChecked) }}</dd></div>
        <div><dt>状态</dt><dd>{{ updateAvailable ? '有新版本待安装' : '正在使用已安装的版本' }}</dd></div>
      </dl>
      <div class="page-actions">
        <button type="button" :disabled="updateChecking || updateApplying" @click="check">{{ updateChecking ? '正在检查…' : '检查更新' }}</button>
        <button v-if="updateAvailable" type="button" :disabled="updateApplying" @click="applyUpdate">{{ updateApplying ? '正在更新…' : '立即更新' }}</button>
      </div>
      <p v-if="result" role="status">{{ result }}</p>
      <p v-if="updateMessage" role="status">{{ updateMessage }}</p>
      <p v-if="!updateSupported" class="muted">离线应用尚未就绪时（例如首次打开或开发模式），检查更新不可用。</p>
    </section>
    <section class="panel" aria-labelledby="auto-update-title">
      <h2 id="auto-update-title">自动更新</h2>
      <label class="check"><input type="checkbox" :checked="autoUpdate" @change="setAutoUpdate(($event.target as HTMLInputElement).checked)"> 自动安装新版本</label>
      <p class="muted">打开后，应用每小时以及每次回到前台时检查新版本；离开应用且没有未保存的输入时，自动完成更新。关闭后仍会检查，并在页面顶部提示，由你决定何时更新。</p>
    </section>
    <section v-if="currentNotes" class="panel" aria-labelledby="notes-title">
      <h2 id="notes-title">本版更新内容</h2>
      <p class="muted">{{ currentNotes.title }}</p>
      <ul><li v-for="item in currentNotes.items" :key="item">{{ item }}</li></ul>
    </section>
  </div>
</template>

<style scoped>
.update-grid { display: grid; gap: 1rem; grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr)); }
.version-facts { display: grid; gap: .5rem; margin: 0 0 1rem; }
.version-facts div { display: flex; justify-content: space-between; gap: 1rem; flex-wrap: wrap; }
.version-facts dt { color: var(--muted, inherit); }
.version-facts dd { margin: 0; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
</style>
