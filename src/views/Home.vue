<script setup lang="ts">
import InterfaceIcon from '../components/InterfaceIcon.vue'
import { ref } from 'vue'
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
  <header class="page-heading dashboard-title"><p class="kicker">{{ date }}</p><h1>日语学习工作台</h1></header>
  <section class="home-hero" aria-labelledby="today-title">
    <div>
      <h2 id="today-title">今天的复习</h2>
      <p v-if="dashboard.loading">正在读取学习进度…</p>
      <p v-else-if="dashboard.counts?.due">有 <strong>{{ dashboard.counts.due }}</strong> 张卡片到期，花几分钟回顾一下。</p>
      <p v-else-if="dashboard.counts?.knowledge">今天暂时没有到期卡片，可以做一组专项练习。</p>
      <p v-else>从一条日语笔记开始，建立自己的学习词库。</p>
      <RouterLink v-if="dashboard.counts?.due" class="action-link" to="/study">进入今日学习 <InterfaceIcon name="arrow" /></RouterLink>
      <RouterLink v-else-if="dashboard.counts?.knowledge" class="action-link" to="/practice">开始专项练习 <InterfaceIcon name="arrow" /></RouterLink>
      <button v-else type="button" @click="focusCapture">收录第一条 <InterfaceIcon name="arrow" /></button>
    </div>
    <div class="hero-illustration" aria-hidden="true"><span></span><span></span><span></span></div>
  </section>
  <p v-if="remind && dashboard.counts && (dashboard.counts.inbox || dashboard.counts.knowledge)" class="notice">
    建议备份当前学习数据。<RouterLink to="/backup">打开备份</RouterLink>
  </p>
  <div class="home-grid">
    <section class="panel capture" aria-labelledby="capture-title">
      <h2 id="capture-title"><span class="section-icon"><InterfaceIcon name="plus" /></span>快速收录</h2>
      <p class="muted">输入日语词汇或短语，一行一条。整理后确认入库。</p>
      <form @submit.prevent="save()">
        <label for="capture-text">日语原文</label>
        <textarea id="capture-text" ref="captureInput" v-model="raw" rows="5" spellcheck="false" :disabled="saving" placeholder="例　差し支えない"></textarea>
        <label for="capture-source">来源 <span class="muted">（选填）</span></label>
        <input id="capture-source" v-model="source" :disabled="saving" placeholder="例　工作会议、Todaii Japanese">
        <div class="page-actions">
          <button type="submit" :disabled="saving || !raw.trim()">{{ preparing ? '正在整理…' : '自动整理' }}</button>
          <button type="button" class="secondary" :disabled="saving || !raw.trim()" @click="save(false)">保存到收件箱</button>
        </div>
        <p v-if="status" role="status">{{ status }}
          <RouterLink v-if="savedId && !saving && status !== '已保存到收件箱。'" :to="'/inbox/' + savedId">查看原文</RouterLink>
        </p>
      </form>
    </section>
    <section class="panel overview">
      <h2><span class="section-icon"><InterfaceIcon name="books" /></span>学习进度</h2>
      <p v-if="dashboard.failed" role="alert">无法读取本地数据库。</p>
      <p v-else-if="dashboard.loading">读取中…</p>
      <dl v-else-if="dashboard.counts">
        <div><dt>待整理</dt><dd>{{ dashboard.counts.inbox }}</dd></div>
        <div><dt>知识点</dt><dd>{{ dashboard.counts.knowledge }}</dd></div>
        <div><dt>到期卡片</dt><dd>{{ dashboard.counts.due }}</dd></div>
      </dl>
      <RouterLink class="inline-link" to="/inbox">查看收件箱 <InterfaceIcon name="arrow" /></RouterLink>
    </section>
  </div>
</template>
