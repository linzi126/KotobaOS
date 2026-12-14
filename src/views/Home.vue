<script setup lang="ts">
import InterfaceIcon from '../components/InterfaceIcon.vue'
import { onMounted, onUnmounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { capture } from '../data/db'
import { useDashboard } from '../store'
import { backupReminderDue, loadBackupPreferences } from '../data/storage-preferences'

const router = useRouter()
const route = useRoute()
const dashboard = useDashboard()
const remind = backupReminderDue(loadBackupPreferences())
const date = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' }).format(new Date())
const raw = ref('')
const source = ref('')
const saving = ref(false)
const preparing = ref(false)
const savedId = ref('')

const status = ref('')
onMounted(() => {
  dashboard.refresh()
  window.addEventListener('focus', dashboard.refresh)
})
onUnmounted(() => window.removeEventListener('focus', dashboard.refresh))
const captureInput = ref<HTMLTextAreaElement>()
function focusCapture() { captureInput.value?.focus() }
async function save(organize = true) {
  if (saving.value || !raw.value.trim()) return
  saving.value = true
  preparing.value = organize
  savedId.value = ''
  status.value = ''
  let entry: { id: string; raw: string; source: string }
  try {
    entry = { id: await capture(raw.value, source.value), raw: raw.value, source: source.value }
    raw.value = ''
    source.value = ''
    savedId.value = entry.id
    status.value = '已保存到收件箱。'
  } catch {
    status.value = '保存失败，输入已保留。请检查浏览器存储权限和可用空间后重试。'
    saving.value = false
    preparing.value = false
    return
  }
  try {
    if (organize) {
      const { quickPrepare } = await import('../data/quick-prepare')
      const result = await quickPrepare(entry)
      if (route.path === '/') await router.push({
        path: '/inbox/' + entry.id, query: { quick: '1', dictionary: result.dictionaryUnavailable ? 'unavailable' : undefined },
      })
    }
  } catch {
    status.value = '原文已保存，自动整理暂未完成。'
  } finally {
    saving.value = false
    preparing.value = false
  }
}
</script>

<template>
  <header class="page-heading dashboard-title"><p class="kicker">{{ date }}</p><h1>我的日语词库</h1></header>
  <div class="simple-home">
    <section class="home-hero" aria-labelledby="today-title">
      <h2 id="today-title">今日复习</h2>
      <p v-if="dashboard.failed" role="alert">无法读取本地词库。</p>
      <p v-else-if="dashboard.loading">正在读取学习进度…</p>
      <dl v-else-if="dashboard.counts?.knowledge" class="today-counts">
        <div><dt>到期复习</dt><dd>{{ dashboard.counts.due }}</dd></div>
        <div><dt>待学新词</dt><dd>{{ dashboard.counts.fresh }}</dd></div>
      </dl>
      <p v-else>收录第一个词后，就可以开始练习。</p>
      <div class="page-actions">
        <RouterLink v-if="dashboard.counts?.knowledge" class="action-link" to="/study">
          {{ dashboard.counts.due ? '开始复习' : dashboard.counts.fresh ? '学习新词' : '查看今日复习' }} <InterfaceIcon name="arrow" />
        </RouterLink>
        <button v-else-if="!dashboard.loading" type="button" @click="focusCapture">收录第一个词 <InterfaceIcon name="arrow" /></button>
        <RouterLink v-if="dashboard.counts?.knowledge" class="listen-entry" to="/dictation">单词听写</RouterLink>
      </div>
    </section>
    <section class="panel capture" aria-labelledby="capture-title">
      <h2 id="capture-title"><span class="section-icon"><InterfaceIcon name="plus" /></span>收录单词</h2>
      <form @submit.prevent="save()">
        <label for="capture-text">日语原文</label>
        <textarea id="capture-text" ref="captureInput" v-model="raw" rows="3" spellcheck="false" :disabled="saving" placeholder="例如 見直す。多个词可换行粘贴。"></textarea>
        <div class="page-actions">
          <button type="submit" :disabled="saving || !raw.trim()">{{ preparing ? '正在整理…' : '自动整理' }}</button>
          <RouterLink v-if="dashboard.counts?.inbox" to="/inbox">收件箱</RouterLink>
        </div>
        <details class="capture-options">
          <summary>稍后整理或补充来源</summary>
          <label for="capture-source">来源（选填）</label>
          <input id="capture-source" v-model="source" :disabled="saving" placeholder="例　工作会议、Todaii Japanese">
          <button type="button" class="secondary" :disabled="saving || !raw.trim()" @click="save(false)">保存到收件箱</button>
        </details>
        <p v-if="status" role="status">{{ status }}
          <RouterLink v-if="savedId && !saving && status !== '已保存到收件箱。'" :to="'/inbox/' + savedId">查看原文</RouterLink>
        </p>
      </form>
    </section>
  </div>
  <p v-if="remind && dashboard.counts && (dashboard.counts.inbox || dashboard.counts.knowledge)" class="notice muted">
    最近未备份。<RouterLink to="/backup">备份学习记录</RouterLink>
  </p>
</template>
