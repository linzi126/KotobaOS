<script setup lang="ts">
import SectionMark from '../components/SectionMark.vue'
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import { formatTime } from '../data/app-update'
import { backupFileName, exportBackup, parseBackup, previewRestore, readBackupFile, restoreBackup, undoLastRestore, type Backup, type RestorePreview } from '../data/backup'
import { db } from '../data/db'
import { applyMeanings, needsMeaning, undoDropEnglish, undoMeanings, type MeaningPatch } from '../data/entries'
import { preferences, savePreferences, speechModes } from '../data/settings'
import { speak, systemVoice } from '../data/speech'
import { chatLimit, draftPrompt, fillNote, mainExample, matchByText, parseDraftReply } from '../data/chat-ai'
import SyncCard from '../components/SyncCard.vue'
import ChatAiPanel from '../components/ChatAiPanel.vue'
import {
  appVersion, applyUpdate, autoUpdate, buildTime, checkForUpdates, lastChecked, setAutoUpdate,
  updateApplying, updateAvailable, updateChecking, type CheckResult,
} from '../pwa'
import { entries, scenes } from '../store'
import { setTheme, theme, themeLabels, type Theme } from '../theme'

// —— 学习 ——
const dailyNew = ref(preferences.dailyNew)
// 打开得慢时界面先出来，读到存好的设置后要跟着更新。
watch(() => preferences.dailyNew, value => { dailyNew.value = value })
async function saveDaily() {
  const value = Math.round(Math.min(200, Math.max(0, Number(dailyNew.value) || 0)))
  dailyNew.value = value
  await savePreferences({ dailyNew: value })
}

// —— 朗读 ——
const voiceName = ref<string>()
const speechMessage = ref('')
onMounted(async () => { voiceName.value = (await systemVoice())?.name ?? '' })
async function testSpeech() {
  speechMessage.value = ''
  try {
    const engine = await speak('お会計お願いします', preferences.speech, preferences.speechRate)
    speechMessage.value = engine === 'system' ? '使用系统日语语音播放。' : '使用 Google 在线朗读播放。'
  } catch (error) { speechMessage.value = error instanceof Error ? error.message : '朗读失败。' }
}

// —— AI 聊天补中文意思 ——
const missing = computed(() => entries.value.filter(needsMeaning))
const batch = ref<(MeaningPatch & { text: string; old: string; selected: boolean })[]>([])
const batchMessage = ref('')
// 复制提示词给 AI 聊天，粘贴回复后先预览再写入。
const chatItems = computed(() => missing.value.slice(0, chatLimit))
const chatPrompt = computed(() => draftPrompt(chatItems.value.map(entry => ({ text: entry.text, context: entry.example })), scenes.value.map(scene => scene.name)))
function applyChat(reply: string, done: () => void) {
  batchMessage.value = ''
  try {
    const { items } = parseDraftReply(reply)
    const find = matchByText(items)
    batch.value = chatItems.value.flatMap(entry => {
      const item = find(entry.text) ?? (entry.reading ? find(entry.reading) : undefined)
      if (!item?.meaning.trim()) return []
      const example = mainExample(item)
      return [{
        id: entry.id, meaning: item.meaning.trim(), reading: item.reading.trim(), example: example.ja, exampleMeaning: example.zh,
        note: fillNote(item, entry.example || example.ja), text: entry.text, old: entry.meaning, selected: true,
      }]
    })
    batchMessage.value = batch.value.length ? `对上了 ${batch.value.length} 条，请核对后写入。` : '回复里的日语和待补的表达对不上。'
    if (batch.value.length) done()
  } catch (error) { batchMessage.value = error instanceof Error ? error.message : '无法读取回复。' }
}
const englishDropped = ref(0)
onMounted(async () => { englishDropped.value = ((await db.settings.get('english-undo'))?.value as { rows?: unknown[] } | undefined)?.rows?.length ?? 0 })
async function undoEnglish() {
  const count = await undoDropEnglish()
  englishDropped.value = 0
  batchMessage.value = `已还原 ${count} 条的英文意思和备注。`
}
async function applyBatch() {
  const count = await applyMeanings(batch.value.filter(item => item.selected))
  batch.value = []
  batchMessage.value = `已写入 ${count} 条。如有问题可以撤销。`
}
async function undoBatch() {
  const count = await undoMeanings()
  batchMessage.value = count ? `已撤销 ${count} 条。` : '没有可撤销的补全。'
}

// —— 备份 ——
const password = ref('')
const backupMessage = ref('')
// shallowRef：备份数据保持普通对象，才能直接写入 IndexedDB。
const pending = shallowRef<Backup & { legacy: boolean }>()
const preview = ref<RestorePreview>()
async function download() {
  backupMessage.value = ''
  restored.value = false
  try {
    let data: unknown = await exportBackup()
    if (password.value) {
      const { encryptBackup } = await import('../data/backup-crypto')
      data = await encryptBackup(data as Backup, password.value)
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }))
    const link = Object.assign(document.createElement('a'), { href: url, download: backupFileName() })
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
    await savePreferences({ backupAt: new Date().toISOString() })
    backupMessage.value = '备份文件已生成。请把它保存到云盘或电脑。'
  } catch (error) { backupMessage.value = error instanceof Error ? error.message : '备份失败。' }
}
const restoring = ref<'' | 'reading' | 'writing'>('')
const restored = ref(false)
function closePreview() { pending.value = undefined; preview.value = undefined }
/** 只列出会有变化的内容。 */
const changes = computed(() => {
  const plan = preview.value
  if (!plan) return []
  return ([['词汇', plan.entries, '条'], ['复习记录', plan.reviewLog, '条'], ['场景', plan.scenes, '个'], ['场景文章', plan.stories, '篇']] as const).flatMap(([name, item, unit]) => {
    const parts = [item.add && `新增 ${item.add} ${unit}`, item.newer && `更新 ${item.newer} ${unit}`].filter(Boolean)
    return parts.length ? [name + '：' + parts.join('，')] : []
  })
})
async function chooseFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  closePreview()
  backupMessage.value = ''
  restored.value = false
  if (!file) return
  restoring.value = 'reading'
  try {
    let data: unknown = readBackupFile(await file.text())
    input.value = ''
    const { decryptBackup, isEncryptedBackup } = await import('../data/backup-crypto')
    if (isEncryptedBackup(data)) data = await decryptBackup(data, password.value)
    const backup = parseBackup(data)
    preview.value = await previewRestore(backup)
    if (changes.value.length) pending.value = backup
    else {
      const count = `${backup.entries.length} 条词汇、${backup.scenes.length} 个场景`
      backupMessage.value = preview.value.entries.older
        ? `不用恢复：备份里的 ${count}，本机都有，而且本机的更新。`
        : `不用恢复：备份里的 ${count}，和本机的完全一样。`
      restored.value = true
      closePreview()
    }
  } catch (error) { backupMessage.value = error instanceof Error ? error.message : '无法读取这个文件。' }
  finally { restoring.value = ''; input.value = '' }
}
async function confirmRestore() {
  if (!pending.value || restoring.value) return
  backupMessage.value = ''
  restoring.value = 'writing'
  try {
    // 按种类说明，不把场景和词加在一起数。
    const summary = changes.value.join('；')
    await restoreBackup(pending.value)
    backupMessage.value = '恢复完成。' + summary + '。'
    restored.value = true
    closePreview()
  } catch (error) { backupMessage.value = '恢复失败，本机数据没有改变：' + (error instanceof Error ? error.message : '') }
  finally { restoring.value = '' }
}
async function undoRestore() {
  restored.value = false
  backupMessage.value = await undoLastRestore() ? '已撤销上次恢复。' : '没有可撤销的恢复。'
}
const persisted = ref<boolean>()
onMounted(async () => { persisted.value = await navigator.storage?.persisted?.() })
async function requestPersist() { persisted.value = await navigator.storage?.persist?.() ?? false }

// —— 旧版数据 ——
const legacyInbox = ref(0)
onMounted(async () => { legacyInbox.value = await db.inbox.filter(row => row.status !== 'filed').count() })

// —— 版本 ——
const updateResult = ref('')
const checkMessages: Record<CheckResult, string> = {
  available: '发现新版本，已下载完成，可以立即更新。', latest: '已是最新版本。', offline: '当前离线，联网后再检查。',
  unsupported: '当前环境未启用离线应用，无法检查更新。', failed: '检查失败，请稍后重试。',
}
async function check() { updateResult.value = checkMessages[await checkForUpdates()] }
</script>

<template>
  <header class="page-head"><SectionMark icon="sliders" /><h1>设置</h1></header>

  <SyncCard />

  <section id="backup" class="card" aria-labelledby="backup-title">
    <h2 id="backup-title">备份与恢复</h2>
    <p class="hint">上次导出：{{ preferences.backupAt ? formatTime(preferences.backupAt) : '还没有导出过' }}</p>
    <div class="actions">
      <button type="button" class="primary" @click="download">导出到本地</button>
      <label class="button ghost file-button">从文件恢复…<input type="file" accept="application/json,.json" @change="chooseFile"></label>
    </div>
    <p v-if="restoring === 'reading'" role="status" class="hint">正在读取备份…</p>
    <div v-if="preview && pending" class="notice backup-result">
      <p>{{ pending.legacy ? '这是旧版备份，会转换成新版格式。' : '' }}将要补上：</p>
      <ul class="plain-list"><li v-for="line in changes" :key="line">{{ line }}</li></ul>
      <p class="hint">只会补上和更新，不会删除本机已有的内容。</p>
      <div class="actions">
        <button type="button" class="primary" :disabled="Boolean(restoring)" @click="confirmRestore">{{ restoring ? '正在恢复…' : '确认恢复' }}</button>
        <button v-if="!restoring" type="button" class="ghost" @click="closePreview">取消</button>
      </div>
    </div>
    <p v-if="backupMessage" role="status" :class="restored ? 'notice success backup-result' : 'hint'">{{ backupMessage }}</p>
    <details>
      <summary>更多</summary>
      <label class="field"><span class="label">备份口令（可选，至少 12 个字符；恢复加密备份时也填在这里）</span><input v-model="password" type="password" autocomplete="new-password"></label>
      <div class="actions"><button type="button" class="ghost" @click="undoRestore">撤销上次恢复</button></div>
    <p class="hint">
      浏览器持久存储：{{ persisted === undefined ? '不支持' : persisted ? '已开启（浏览器不会自动清理数据）' : '未开启' }}
      <button v-if="persisted === false" type="button" class="link" @click="requestPersist">申请开启</button>
    </p>
    </details>
  </section>

  <section class="card" aria-labelledby="look-title">
    <h2 id="look-title">外观</h2>
    <p class="hint">按设备当地时间，07:00 切换浅色，19:00 切换深色。手动选择后保持固定。</p>
    <div class="segmented" role="radiogroup" aria-label="主题">
      <button v-for="(label, key) in themeLabels" :key="key" type="button" role="radio" :aria-checked="theme === key" :class="{ on: theme === key }" @click="setTheme(key as Theme)">{{ label }}</button>
    </div>
  </section>

  <section class="card" aria-labelledby="study-title">
    <h2 id="study-title">学习</h2>
    <label class="field inline">
      <span class="label">每天最多学新表达</span>
      <input v-model.number="dailyNew" type="number" min="0" max="200" inputmode="numeric" @change="saveDaily">
    </label>
    <label class="check"><input type="checkbox" :checked="preferences.showReading" @change="savePreferences({ showReading: ($event.target as HTMLInputElement).checked })"> 认读题显示读音</label>
    <p class="hint">复习按 FSRS 记忆曲线安排，目标记住率 90%。待复习的会优先出现，新表达在每日上限内按收录顺序出现。</p>
  </section>

  <section class="card" aria-labelledby="speech-title">
    <h2 id="speech-title">朗读</h2>
    <label class="field">
      <span class="label">朗读方式</span>
      <select :value="preferences.speech" @change="savePreferences({ speech: ($event.target as HTMLSelectElement).value as typeof preferences.speech })">
        <option v-for="(label, key) in speechModes" :key="key" :value="key">{{ label }}</option>
      </select>
    </label>
    <label class="field">
      <span class="label">语速 {{ preferences.speechRate.toFixed(1) }}</span>
      <input type="range" min="0.5" max="1.3" step="0.1" :value="preferences.speechRate" @change="savePreferences({ speechRate: Number(($event.target as HTMLInputElement).value) })">
    </label>
    <p class="hint">
      本机日语语音：{{ voiceName === undefined ? '检测中…' : voiceName || '未找到（自动模式会改用 Google 在线朗读）' }}。
      Google 在线朗读需要联网，只发送当前要读的日语。
    </p>
    <div class="actions"><button type="button" class="ghost" @click="testSpeech">试听</button></div>
    <p v-if="speechMessage" class="hint" role="status">{{ speechMessage }}</p>
  </section>

  <section class="card" aria-labelledby="ai-title">
    <h2 id="ai-title">AI 聊天补全</h2>
    <p class="hint">在收录页或这里点「复制提示词」，粘贴到 Claude、ChatGPT 等 AI 聊天里，再把回复粘贴回来即可。应用自己不会联网发送内容。</p>
    <div v-if="missing.length || batch.length || batchMessage || englishDropped" class="sub-section">
      <h3>批量补中文意思</h3>
      <p class="hint">{{ missing.length }} 条表达还没有中文意思。AI 会同时给出词性、JLPT 考点和常用例句（原来没有例句的才补上）。每次处理 {{ chatLimit }} 条，核对后再写入，可以撤销。</p>
      <ChatAiPanel v-if="missing.length" :prompt="chatPrompt" :count="chatItems.length" storage-key="kotoba-chat-meaning-reply"
        apply-label="生成预览" @apply="applyChat" />
      <div class="actions">
        <button type="button" class="ghost" @click="undoBatch">撤销上次写入</button>
        <button v-if="englishDropped" type="button" class="link" @click="undoEnglish">还原已去掉的英文（{{ englishDropped }} 条）</button>
      </div>
      <table v-if="batch.length" class="table">
        <thead><tr><th>写入</th><th>日语</th><th>中文意思</th></tr></thead>
        <tbody>
          <tr v-for="item in batch" :key="item.id">
            <td><input v-model="item.selected" type="checkbox" :aria-label="'写入 ' + item.text"></td>
            <td lang="ja">{{ item.text }}<br><small class="muted">{{ item.reading }}</small></td>
            <td>
              <input v-model="item.meaning" :aria-label="item.text + ' 的中文意思'"><small v-if="item.old" class="muted">原：{{ item.old }}</small>
              <small v-if="item.note" class="muted pre">{{ item.note }}</small>
            </td>
          </tr>
        </tbody>
      </table>
      <div v-if="batch.length" class="actions"><button type="button" class="primary" @click="applyBatch">写入选中的 {{ batch.filter(item => item.selected).length }} 条</button></div>
      <p v-if="batchMessage" class="hint" role="status">{{ batchMessage }}</p>
    </div>
  </section>

  <section v-if="legacyInbox" class="card">
    <h2>旧版收件箱</h2>
    <p class="hint">旧版收件箱里还有 {{ legacyInbox }} 条没整理的原文。<RouterLink to="/inbox">查看并收录</RouterLink></p>
  </section>

  <section class="card" aria-labelledby="version-title">
    <h2 id="version-title">版本更新</h2>
    <dl class="facts">
      <div><dt>版本号</dt><dd data-testid="app-version">{{ appVersion }}</dd></div>
      <div><dt>构建时间</dt><dd>{{ formatTime(buildTime) }}</dd></div>
      <div><dt>上次检查</dt><dd data-testid="last-checked">{{ formatTime(lastChecked) }}</dd></div>
    </dl>
    <div class="actions">
      <button type="button" class="ghost" :disabled="updateChecking || updateApplying" @click="check">{{ updateChecking ? '正在检查…' : '检查更新' }}</button>
      <button v-if="updateAvailable" type="button" :disabled="updateApplying" @click="applyUpdate">立即更新</button>
    </div>
    <p v-if="updateResult" role="status" class="hint">{{ updateResult }}</p>
    <label class="check"><input type="checkbox" :checked="autoUpdate" @change="setAutoUpdate(($event.target as HTMLInputElement).checked)"> 自动安装新版本</label>
  </section>
</template>
