<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import { exportBackup, parseBackup, restoreBackup, type Backup } from '../data/backup'

import { decryptBackup, encryptBackup, isEncryptedBackup } from '../data/backup-crypto'
import { loadBackupPreferences, reminderIntervals, storeBackupPreferences } from '../data/storage-preferences'

const preferences = ref(loadBackupPreferences())
const exportPassword = ref('')
const repeatPassword = ref('')
const importPassword = ref('')
const encryptedFile = shallowRef<unknown>()
const persisted = ref<boolean>()
const storageMessage = ref('')
const canPersist = typeof navigator.storage?.persist === 'function'

onMounted(async () => {
  try { persisted.value = await navigator.storage?.persisted?.() }
  catch { storageMessage.value = '无法读取持久化存储状态。' }
})

async function requestPersistence() {
  try {
    persisted.value = await navigator.storage.persist()
    storageMessage.value = persisted.value ? '浏览器已批准持久化存储。' : '浏览器未批准，请继续定期备份。'
  } catch { storageMessage.value = '无法申请持久化存储，请继续定期备份。' }
}

function updateReminder() {
  try {
    storeBackupPreferences(preferences.value)
    storageMessage.value = '已保存此设备的提醒设置。'
  } catch { storageMessage.value = '浏览器无法保存提醒设置。' }
}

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
async function download(encrypted = false) {
  if (busy.value) return
  if (encrypted && exportPassword.value !== repeatPassword.value) {
    message.value = '两次输入的备份口令不同。'
    return
  }
  busy.value = true
  message.value = ''
  try {
    const backup = await exportBackup()
    const data = encrypted ? await encryptBackup(backup, exportPassword.value) : backup
    const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'kotoba-os-' + backup.exportedAt.slice(0, 10) + (encrypted ? '.encrypted.json' : '.json')
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
    preferences.value.exportedAt = backup.exportedAt
    try { storeBackupPreferences(preferences.value) } catch { storageMessage.value = '备份已生成，浏览器无法保存提醒时间。' }
    if (encrypted) {
      exportPassword.value = ''
      repeatPassword.value = ''
    }
    message.value = encrypted ? '已生成加密 JSON 备份。' : '已生成完整 JSON 备份。'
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
  encryptedFile.value = undefined
  importPassword.value = ''
  message.value = ''
  try {
    const data: unknown = JSON.parse(await file.text())
    if (isEncryptedBackup(data)) encryptedFile.value = data
    else candidate.value = parseBackup(data)
  }
  catch (error) { showError(error) }
  finally { busy.value = false }
}
async function unlock() {
  if (!encryptedFile.value || busy.value) return
  busy.value = true
  message.value = ''
  try {
    candidate.value = await decryptBackup(encryptedFile.value, importPassword.value)
    encryptedFile.value = undefined
    importPassword.value = ''
  } catch (error) { showError(error) }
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
      <button type="button" :disabled="busy" @click="download()">下载 JSON 备份</button>
      <details class="workflow">
        <summary>下载加密备份</summary>
        <p class="muted">使用至少 12 个字符。请妥善保管口令，忘记后无法恢复加密文件。</p>
        <form @submit.prevent="download(true)">
          <label for="backup-password">加密口令</label>
          <input id="backup-password" v-model="exportPassword" type="password" autocomplete="new-password" required minlength="12" :disabled="busy">
          <label for="backup-repeat">再次输入加密口令</label>
          <input id="backup-repeat" v-model="repeatPassword" type="password" autocomplete="new-password" required minlength="12" :disabled="busy">
          <button type="submit" :disabled="busy">下载加密 JSON</button>
        </form>
      </details>
    </section>
    <section class="panel">
      <h2>合并恢复</h2>
      <p class="muted">先验证文件，再确认导入。若同一 ID 的内容不同，将取消整次合并。</p>
      <label for="backup-file">选择 Kotoba OS 备份</label>
      <input id="backup-file" type="file" accept=".json,application/json" :disabled="busy" @change="preview">
      <form v-if="encryptedFile" @submit.prevent="unlock">
        <label for="restore-password">备份口令</label>
        <input id="restore-password" v-model="importPassword" type="password" autocomplete="off" :disabled="busy" required>
        <button type="submit" :disabled="busy || !importPassword">解密并预览</button>
      </form>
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
  <section class="panel workflow">
    <h2>本机保存</h2>
    <label for="backup-interval">备份提醒</label>
    <select id="backup-interval" v-model.number="preferences.reminderDays" @change="updateReminder">
      <option v-for="interval in reminderIntervals" :key="interval" :value="interval">{{ interval ? '每 ' + interval + ' 天' : '关闭' }}</option>
    </select>
    <p class="muted">上次生成备份：{{ preferences.exportedAt ? new Date(preferences.exportedAt).toLocaleDateString() : '暂无' }}</p>
    <p class="muted">持久化存储：{{ persisted === true ? '已获批准' : persisted === false ? '未获批准' : '状态未知' }}</p>
    <button v-if="canPersist && !persisted" class="secondary" type="button" @click="requestPersistence">申请持久化存储</button>
    <p v-else-if="!canPersist" class="muted">当前浏览器不提供持久化申请。</p>
    <p v-if="storageMessage" role="status">{{ storageMessage }}</p>
  </section>
</template>
