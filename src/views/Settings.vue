<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import { formatTime } from '../data/app-update'
import { backupFileName, exportBackup, parseBackup, previewRestore, restoreBackup, undoLastRestore, type Backup, type RestorePreview } from '../data/backup'
import { db } from '../data/db'
import { applyMeanings, needsMeaning, undoDropEnglish, undoMeanings, type MeaningPatch } from '../data/entries'
import { preferences, savePreferences, speechModes } from '../data/settings'
import { speak, systemVoice } from '../data/speech'
import { chatLimit, draftPrompt, fillNote, mainExample, matchByText, parseDraftReply } from '../data/chat-ai'
import ChatAiPanel from '../components/ChatAiPanel.vue'
import {
  appVersion, applyUpdate, autoUpdate, buildTime, checkForUpdates, lastChecked, setAutoUpdate,
  updateApplying, updateAvailable, updateChecking, type CheckResult,
} from '../pwa'
import { entries, scenes } from '../store'
import { setTheme, theme, themeLabels, type Theme } from '../theme'
import { useRoute, useRouter } from 'vue-router'
import { renderSVG } from 'uqr'
import { bindOldSyncState, clearSync, loadSyncConfig, parseSyncCode, saveSyncConfig, syncLink, undoLastSync, type SyncConfig } from '../data/sync'
import { disconnectProjectSync, finishProjectLogin, loginForProjectSync, projectSyncUrl } from '../data/project-sync'
import { runSync, startAutoSync, syncStatus, waitForSync } from '../sync-runner'

// —— 学习 ——
const dailyNew = ref(preferences.dailyNew)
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

// —— GitHub 同步 ——
const savedSync = loadSyncConfig()
const sync = ref<SyncConfig>(savedSync ?? { repo: '', branch: 'main', path: 'kotoba-sync.json', token: '', auto: true })
const syncOn = ref(Boolean(savedSync))
const syncError = ref('')
const syncUndoMessage = ref('')
const syncBusy = ref(false)
const confirmPublicSync = ref(false)

async function saveSync(config = sync.value) {
  syncError.value = ''
  try {
    await waitForSync()
    const previous = loadSyncConfig()
    if (previous) await bindOldSyncState(previous)
    sync.value = saveSyncConfig(config)
    syncOn.value = true
    if (previous?.auth === 'project' && previous.token !== config.token) {
      void disconnectProjectSync(previous.token).catch(() => undefined)
    }
    startAutoSync()
    await runSync()
  } catch (error) { syncError.value = error instanceof Error ? error.message : '同步设置不完整。' }
}
async function stopSync() {
  const previous = loadSyncConfig()
  syncBusy.value = true
  syncError.value = ''
  try {
    await waitForSync()
    await clearSync()
    sync.value = { repo: sync.value.repo, branch: sync.value.branch, path: sync.value.path, auto: true, token: '' }
    syncOn.value = false
    syncStatus.state = 'off'
    syncStatus.message = ''
    if (previous?.auth === 'project' && projectSyncUrl) await disconnectProjectSync(previous.token).catch(() => {
      syncError.value = '已停止本机同步。授权服务暂不可用，你可以在 GitHub 的应用授权设置中撤销授权。'
    })
  } catch (error) { syncError.value = error instanceof Error ? error.message : '停止同步失败。' }
  finally { syncBusy.value = false }
}
async function undoSync() {
  syncUndoMessage.value = await undoLastSync() ? '已撤销上次同步拉取的改动。' : '没有可撤销的同步。'
}
// 带到其他设备：同步链接和二维码（里面有令牌）。
const link = computed(() => syncOn.value ? syncLink(sync.value, location.href) : '')
const showQr = ref(false)
const qrSvg = computed(() => showQr.value && link.value ? renderSVG(link.value, { border: 2 }) : '')
const linkCopied = ref(false)
async function copyLink() {
  try { await navigator.clipboard.writeText(link.value); linkCopied.value = true } catch { showQr.value = true }
}
// 从同步链接打开：先把设置从地址栏去掉，再请用户确认。
const route = useRoute()
const router = useRouter()
const incoming = ref<SyncConfig>()
if (typeof route.query.github_login === 'string' || typeof route.query.github_error === 'string') {
  const code = typeof route.query.github_login === 'string' ? route.query.github_login : ''
  const reason = typeof route.query.github_error === 'string' ? route.query.github_error : ''
  const reasons: Record<string, string> = {
    account: '请用 linzi126 的 GitHub 账号登录。',
    cancelled: '已取消 GitHub 授权。',
    repo: '请在 GitHub 给同步用的 GitHub App 授予 KotobaOS 仓库的内容读写权限。',
  }
  onMounted(async () => {
    await router.replace({ path: '/settings', query: {} })
    document.getElementById('sync')?.scrollIntoView({ block: 'start' })
    if (!code || !projectSyncUrl) {
      syncError.value = Object.hasOwn(reasons, reason) ? reasons[reason] : 'GitHub 登录未完成，请重试。'
      return
    }
    syncBusy.value = true
    try { await saveSync(await finishProjectLogin(code)) }
    catch (error) { syncError.value = error instanceof Error ? error.message : 'GitHub 登录未完成。' }
    finally { syncBusy.value = false }
  })
}

async function authorizeProject() {
  syncBusy.value = true
  syncError.value = ''
  try { await loginForProjectSync() }
  catch { syncError.value = '无法打开 GitHub 授权，请重试。'; syncBusy.value = false }
}
if (typeof route.query.sync === 'string') {
  const parsed = parseSyncCode(route.query.sync)
  if (parsed) incoming.value = parsed
  else syncError.value = '同步链接无效或不完整，请在已开启同步的设备上重新复制。'
  void router.replace({ path: '/settings', query: {} })
  onMounted(() => document.getElementById('sync')?.scrollIntoView({ block: 'start' }))
}
async function acceptIncoming() {
  if (!incoming.value) return
  sync.value = incoming.value
  incoming.value = undefined
  await saveSync()
}

// —— 备份 ——
const password = ref('')
const backupMessage = ref('')
// shallowRef：备份数据保持普通对象，才能直接写入 IndexedDB。
const pending = shallowRef<Backup & { legacy: boolean }>()
const preview = ref<RestorePreview>()
async function download() {
  backupMessage.value = ''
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
async function chooseFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  pending.value = undefined
  preview.value = undefined
  backupMessage.value = ''
  if (!file) return
  try {
    let value: unknown = JSON.parse(await file.text())
    const crypto = await import('../data/backup-crypto')
    if (crypto.isEncryptedBackup(value)) value = await crypto.decryptBackup(value, password.value)
    pending.value = parseBackup(value)
    preview.value = await previewRestore(pending.value)
  } catch (error) { backupMessage.value = error instanceof Error ? error.message : '无法读取这个文件。' }
}
async function confirmRestore() {
  if (!pending.value) return
  try {
    const result = await restoreBackup(pending.value)
    backupMessage.value = `恢复完成：新增 ${result.added} 条，更新 ${result.updated} 条，本机较新而保留 ${result.kept} 条。`
    pending.value = undefined
    preview.value = undefined
  } catch (error) { backupMessage.value = '恢复失败，本机数据没有改变：' + (error instanceof Error ? error.message : '') }
}
async function undoRestore() {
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
  <header class="page-head"><h1>设置</h1></header>

  <section id="backup" class="card" aria-labelledby="backup-title">
    <h2 id="backup-title">备份与恢复</h2>
    <p class="hint">本机词库保存在浏览器中。换手机、清理浏览器之前可以导出备份。上次备份：{{ preferences.backupAt ? formatTime(preferences.backupAt) : '从未备份' }}。</p>
    <label class="field"><span class="label">备份口令（可选，至少 12 个字符；恢复加密备份时也填在这里）</span><input v-model="password" type="password" autocomplete="new-password"></label>
    <div class="actions">
      <button type="button" class="primary" @click="download">下载备份</button>
      <label class="button ghost file-button">从备份恢复…<input type="file" accept="application/json,.json" @change="chooseFile"></label>
      <button type="button" class="ghost" @click="undoRestore">撤销上次恢复</button>
    </div>
    <div v-if="preview && pending" class="notice">
      <p>{{ pending.legacy ? '这是旧版备份，会转换成新版格式。' : '' }}将要合并：</p>
      <ul class="plain-list">
        <li>场景：新增 {{ preview.scenes.add }}，更新 {{ preview.scenes.newer }}，相同 {{ preview.scenes.same }}</li>
        <li>表达：新增 {{ preview.entries.add }}，更新 {{ preview.entries.newer }}，本机较新保留 {{ preview.entries.older }}，相同 {{ preview.entries.same }}</li>
        <li>复习记录：新增 {{ preview.reviewLog.add }}</li>
        <li>场景文章：新增 {{ preview.stories.add }}，更新 {{ preview.stories.newer }}</li>
      </ul>
      <p class="hint">不会删除本机已有的任何内容。</p>
      <div class="actions"><button type="button" class="primary" @click="confirmRestore">确认恢复</button><button type="button" class="ghost" @click="pending = undefined; preview = undefined">取消</button></div>
    </div>
    <p v-if="backupMessage" role="status" class="hint">{{ backupMessage }}</p>
    <p class="hint">
      浏览器持久存储：{{ persisted === undefined ? '不支持' : persisted ? '已开启（浏览器不会自动清理数据）' : '未开启' }}
      <button v-if="persisted === false" type="button" class="link" @click="requestPersist">申请开启</button>
    </p>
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

  <section id="sync" class="card" aria-labelledby="sync-title">
    <h2 id="sync-title">GitHub 同步</h2>
    <p v-if="!projectSyncUrl" class="hint">一键登录服务尚未接入。手动设置可把词库同步到 GitHub 仓库的 JSON 文件。公开仓库中的内容任何人都能查看。</p>
    <template v-if="projectSyncUrl && !incoming">
      <p class="hint">默认目标是 linzi126/KotobaOS 的 kotoba-sync.json。GitHub 登录后可自动同步。</p>
      <div v-if="confirmPublicSync" class="notice" role="region" aria-label="确认公开同步">
        <p>词库、备注、复习记录和提交历史将保存在公开仓库，任何人都能查看。</p>
        <div class="actions">
          <button type="button" class="primary" :disabled="syncBusy" @click="authorizeProject">同意公开并登录 GitHub</button>
          <button type="button" class="ghost" :disabled="syncBusy" @click="confirmPublicSync = false">取消</button>
        </div>
      </div>
      <div v-else class="actions">
        <button type="button" class="primary" :disabled="syncBusy || syncStatus.state === 'syncing'"
          @click="sync.auth === 'project' ? runSync() : (confirmPublicSync = true)">同步到 GitHub</button>
        <button v-if="sync.auth === 'project' && syncStatus.state === 'error'" type="button" class="ghost"
          :disabled="syncBusy" @click="confirmPublicSync = true">重新授权</button>
      </div>
    </template>
    <div v-if="incoming" class="notice sync-incoming" role="region" aria-label="从同步链接开启">
      <p>要在这台设备上开启同步吗？仓库 <b>{{ incoming.repo }}</b>，文件 {{ incoming.path }}。这台设备上的词库会和 GitHub 上的合并，不会丢失。</p>
      <div class="actions">
        <button type="button" class="primary" @click="acceptIncoming">开启同步</button>
        <button type="button" class="ghost" @click="incoming = undefined">不用了</button>
      </div>
    </div>
    <details v-if="sync.auth !== 'project'" :open="!projectSyncUrl && !syncOn && !incoming">
      <summary>{{ projectSyncUrl ? '手动令牌设置' : syncOn ? '修改同步设置' : '设置步骤' }}</summary>
      <ol class="plain-list small">
        <li>在 GitHub 新建一个仓库（公开或私有都可以），或用已有的仓库。</li>
        <li>打开 <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">GitHub → 新建 Fine-grained 访问令牌</a>：只选这个仓库，权限 Repository permissions → Contents 选「Read and write」。</li>
        <li>把仓库名和令牌填在下面。令牌只保存在这台设备的浏览器里，不会写进同步文件或备份。</li>
      </ol>
      <label class="field"><span class="label">仓库（用户名/仓库名）</span><input v-model.trim="sync.repo" placeholder="例如：linzi126/zhanggao-data" autocomplete="off" spellcheck="false"></label>
      <div class="inline-fields">
        <label class="field grow"><span class="label">分支</span><input v-model.trim="sync.branch" autocomplete="off" spellcheck="false"></label>
        <label class="field grow"><span class="label">文件路径</span><input v-model.trim="sync.path" autocomplete="off" spellcheck="false"></label>
      </div>
      <label class="field"><span class="label">访问令牌</span><input v-model.trim="sync.token" type="password" autocomplete="off" placeholder="github_pat_…"></label>
      <label class="check"><input v-model="sync.auto" type="checkbox"> 自动同步（打开应用、改动后、每 5 分钟、切到后台时）</label>
      <div class="actions"><button type="button" class="primary" :disabled="syncBusy" @click="saveSync()">{{ syncOn ? '保存并同步' : '开始同步' }}</button></div>
    </details>
    <p v-if="syncError" class="notice error" role="alert">{{ syncError }}</p>
    <template v-if="syncOn">
      <p class="sync-status" :class="syncStatus.state" role="status">
        <span class="dot" aria-hidden="true"></span>
        {{ syncStatus.state === 'syncing' ? '正在同步…' : syncStatus.message || '已开启同步。' }}
        <small v-if="syncStatus.at" class="muted">（{{ formatTime(syncStatus.at) }}）</small>
      </p>
      <component :is="sync.auth === 'project' ? 'details' : 'div'">
        <summary v-if="sync.auth === 'project'">同步管理</summary>
        <div class="actions">
          <button v-if="sync.auth !== 'project'" type="button" :disabled="syncStatus.state === 'syncing' || syncBusy" @click="runSync">立即同步</button>
          <a class="button ghost" :href="`https://github.com/${sync.repo}/commits/${sync.branch}/${sync.path}`" target="_blank" rel="noopener">在 GitHub 查看历史</a>
          <button type="button" class="ghost" @click="undoSync">撤销上次同步拉取的改动</button>
          <button type="button" class="ghost danger" :disabled="syncBusy" @click="stopSync">停止同步</button>
        </div>
        <p v-if="syncUndoMessage" class="hint" role="status">{{ syncUndoMessage }}</p>
      </component>
      <div v-if="link" class="sync-share">
        <h3>在其他设备上同步</h3>
        <p class="hint">在手机上扫二维码，或把链接发给自己，在另一台设备打开，点「开启同步」就行，不用再填令牌。链接里带着访问令牌，只发给自己。</p>
        <div class="actions">
          <button type="button" @click="copyLink">{{ linkCopied ? '已复制同步链接' : '复制同步链接' }}</button>
          <button type="button" class="ghost" :aria-expanded="showQr" @click="showQr = !showQr">{{ showQr ? '收起二维码' : '显示二维码' }}</button>
        </div>
        <!-- eslint-disable-next-line vue/no-v-html -- 二维码 SVG 由本地库生成 -->
        <div v-if="qrSvg" class="sync-qr" role="img" aria-label="同步链接二维码" v-html="qrSvg"></div>
      </div>
      <p class="hint">同步按最后修改时间合并，删除也会同步。停止同步后，GitHub 上的文件及提交历史仍可查看。</p>
    </template>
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
