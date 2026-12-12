<script setup lang="ts">
import { ref } from 'vue'
import { capture } from '../data/db'
import { useDashboard } from '../store'
import { backupReminderDue, loadBackupPreferences } from '../data/storage-preferences'

const dashboard = useDashboard()
const remind = backupReminderDue(loadBackupPreferences())
const raw = ref('')
const source = ref('')
const saving = ref(false)
const status = ref('')
async function save() {
  if (saving.value || !raw.value.trim()) return
  saving.value = true
  status.value = ''
  try {
    await capture(raw.value, source.value)
    raw.value = ''
    source.value = ''
    status.value = '已保存到收件箱。'
  } catch {
    status.value = '保存失败，输入已保留。请检查浏览器存储权限和可用空间后重试。'
  } finally { saving.value = false }
}
</script>

<template>
  <div class="page-heading home-hero">
    <p class="kicker" lang="ja">日本語知識・学習管理システム</p>
    <h1>日语学习工作台</h1>
    <RouterLink class="action-link" to="/study">进入今日学习</RouterLink>
  </div>
  <p v-if="remind && dashboard.counts && (dashboard.counts.inbox || dashboard.counts.knowledge)" class="notice">
    建议备份当前学习数据。<RouterLink to="/backup">打开备份</RouterLink>
  </p>
  <div class="home-grid">
    <section class="panel capture" aria-labelledby="capture-title">
      <h2 id="capture-title">快速收录</h2>
      <p class="muted">粘贴单词、短语或一段日文，先保留原文，之后再整理。</p>
      <form @submit.prevent="save">
        <label for="capture-text">日语原文</label>
        <textarea id="capture-text" v-model="raw" rows="6" spellcheck="false" :disabled="saving" placeholder="例　差し支えない"></textarea>
        <label for="capture-source">来源 <span class="muted">（选填）</span></label>
        <input id="capture-source" v-model="source" :disabled="saving" placeholder="例　工作会议、Todaii Japanese">
        <button type="submit" :disabled="saving || !raw.trim()">{{ saving ? '保存中…' : '保存到收件箱' }}</button>
        <p v-if="status" role="status">{{ status }}</p>
      </form>
    </section>
    <section class="panel overview">
      <h2>本地学习数据</h2>
      <p v-if="dashboard.failed" role="alert">无法读取本地数据库。</p>
      <p v-else-if="dashboard.loading">读取中…</p>
      <dl v-else-if="dashboard.counts">
        <div><dt>待整理</dt><dd>{{ dashboard.counts.inbox }}</dd></div>
        <div><dt>知识点</dt><dd>{{ dashboard.counts.knowledge }}</dd></div>
        <div><dt>到期卡片</dt><dd>{{ dashboard.counts.due }}</dd></div>
      </dl>
      <RouterLink to="/inbox">查看收件箱 →</RouterLink>

    </section>
  </div>
</template>
