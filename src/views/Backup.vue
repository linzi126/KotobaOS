<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { exportBackup, parseBackup, restoreBackup, type Backup } from '../data/backup'

const candidate = shallowRef<Backup>()
const total = computed(() => candidate.value ? Object.values(candidate.value.tables).reduce((sum, rows) => sum + rows.length, 0) : 0)
const busy = ref(false)
const message = ref('')
const labels: Record<string, string> = {
  inbox: '收件箱', knowledge: '知识点', meanings: '词义', readings: '读音', examples: '例句', tags: '标签',
  knowledgeTags: '知识标签', relations: '关联', encounters: '遇见记录', cards: '学习卡', reviews: '复习记录',
  exercises: '练习', attempts: '作答', mistakes: '错题', usages: '实际运用', sessions: '会话', settings: '设置', imports: '导入记录',
}
function showError(error: unknown) {
  message.value = error instanceof Error ? error.message : '操作失败，请重试。'
}
async function download() {
  busy.value = true
  message.value = ''
  try {
    const backup = await exportBackup()
    const url = URL.createObjectURL(new Blob([JSON.stringify(backup)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'kotoba-os-' + backup.exportedAt.slice(0, 10) + '.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
    message.value = '已生成完整 JSON 备份。'
  } catch (error) { showError(error) }
  finally { busy.value = false }
}
async function preview(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  busy.value = true
  candidate.value = undefined
  message.value = ''
  try { candidate.value = parseBackup(JSON.parse(await file.text())) }
  catch (error) { showError(error) }
  finally { busy.value = false }
}
async function restore() {
  if (!candidate.value || busy.value) return
  busy.value = true
  message.value = ''
  try {
    const result = await restoreBackup(candidate.value)
    message.value = '恢复完成，新增 ' + result.added + ' 条，跳过 ' + result.identical + ' 条相同记录。'
    candidate.value = undefined
  } catch (error) { showError(error) }
  finally { busy.value = false }
}
</script>

<template>
  <div class="page-heading"><h1>备份与恢复</h1><p class="muted">使用 JSON 文件把数据迁移到另一台设备。</p></div>
  <div class="backup-grid">
    <section class="panel">
      <h2>完整备份</h2>
      <p class="muted">数据存储在当前浏览器。清理站点数据或系统回收空间时可能丢失，请定期下载备份。</p>
      <button type="button" :disabled="busy" @click="download">下载 JSON 备份</button>
    </section>
    <section class="panel">
      <h2>合并恢复</h2>
      <p class="muted">先验证文件，再确认导入。若同一 ID 的内容不同，将取消整次合并。</p>
      <label for="backup-file">选择 Kotoba OS 备份</label>
      <input id="backup-file" type="file" accept=".json,application/json" :disabled="busy" @change="preview">
      <template v-if="candidate">
        <h3>备份预览</h3>
        <p>{{ new Date(candidate.exportedAt).toLocaleString() }} · {{ total }} 条记录</p>
        <ul class="preview-list">
          <li v-for="(rows, name) in candidate.tables" :key="name" v-show="rows.length">{{ labels[name] }} {{ rows.length }}</li>
        </ul>
        <button type="button" :disabled="busy" @click="restore">确认合并</button>
        <button class="secondary" type="button" :disabled="busy" @click="candidate = undefined">取消</button>
      </template>
    </section>
  </div>
  <p v-if="message" class="notice" role="status">{{ message }}</p>
</template>
