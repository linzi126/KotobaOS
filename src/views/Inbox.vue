<script setup lang="ts">
import { computed, ref, watchEffect } from 'vue'
import { liveQuery } from 'dexie'
import { db } from '../data/db'
import { importRawFile, parseRawFile } from '../data/organize'
import { makeBatchPrompt, parseBatchCandidates, saveBatchCandidates } from '../data/ai'
import type { Candidate } from '../data/organize'
import type { Inbox } from '../data/model'

const page = ref(0)
const pageSize = 30
const result = ref<{ entries: Inbox[]; total: number }>()
const failed = ref(false)
const status: Record<Inbox['status'], string> = {
  pending: '待整理', processing: '整理中', review: '待确认', filed: '已入库', failed: '处理失败',
}
const pending = ref<{ name: string; entries: Awaited<ReturnType<typeof parseRawFile>> }>()
const message = ref('')
const importing = ref(false)
const fileBusy = ref<'read' | 'write'>()
const written = ref(0)

const chosen = ref<Inbox[]>([])
const batchOpen = ref(false)
const aiJson = ref('')
const batchMessage = ref('')
const preview = ref<Map<string, Candidate[]>>()
const prompt = computed(() => chosen.value.length ? makeBatchPrompt(chosen.value) : '')

function toggle(entry: Inbox) {
  if (chosen.value.some(row => row.id === entry.id)) chosen.value = chosen.value.filter(row => row.id !== entry.id)
  else if (chosen.value.length < 20) chosen.value = [...chosen.value, entry]
  preview.value = undefined
  batchMessage.value = ''
}

function previewBatch() {
  preview.value = undefined
  batchMessage.value = ''
  try { preview.value = parseBatchCandidates(aiJson.value, chosen.value.map(row => row.id)) }
  catch (error) { batchMessage.value = error instanceof Error ? error.message : '候选无效。' }
}

async function saveBatch() {
  if (!preview.value || importing.value) return
  importing.value = true
  try {
    const count = preview.value.size
    await saveBatchCandidates(preview.value)
    chosen.value = []
    aiJson.value = ''
    preview.value = undefined
    batchMessage.value = '已保存 ' + count + ' 条待确认草稿。'
  } catch (error) { batchMessage.value = error instanceof Error ? error.message : '草稿保存失败。' }
  finally { importing.value = false }
}

async function previewFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || importing.value) return
  importing.value = true
  fileBusy.value = 'read'
  pending.value = undefined
  message.value = ''
  try { pending.value = { name: file.name, entries: await parseRawFile(file) } }
  catch (error) { message.value = error instanceof Error ? error.message : '文件解析失败。' }
  finally { importing.value = false; fileBusy.value = undefined }
}

async function confirmImport() {
  if (!pending.value || importing.value) return
  importing.value = true
  fileBusy.value = 'write'
  written.value = 0
  message.value = ''
  try {
    const count = await importRawFile(pending.value.name, pending.value.entries, db, value => { written.value = value })
    pending.value = undefined
    page.value = 0
    message.value = '已收录 ' + count + ' 条原文。'
  } catch { message.value = '导入失败，原有数据未变更。' }
  finally { importing.value = false; fileBusy.value = undefined }
}

watchEffect(onCleanup => {
  const offset = page.value * pageSize
  const subscription = liveQuery(() => db.transaction('r', db.inbox, async () => ({
    entries: await db.inbox.orderBy('createdAt').reverse().offset(offset).limit(pageSize).toArray(),
    total: await db.inbox.count(),
  }))).subscribe({
    next: value => { result.value = value; failed.value = false },
    error: () => { failed.value = true },
  })
  onCleanup(() => subscription.unsubscribe())
})
</script>

<template>
  <div class="page-heading"><h1>收件箱</h1><p class="muted">已保存的日语原文和出处。</p></div>
  <RouterLink class="action-link" to="/">收录新内容</RouterLink>
  <details class="panel workflow">
    <summary>批量导入原文</summary>
    <p class="muted">TXT 每行一条。CSV 使用 raw 和可选 source 列。JSON 为原文字符串或含 raw、source 的对象数组。</p>
    <label for="raw-file">选择原文文件</label>
    <input id="raw-file" type="file" accept=".txt,.csv,.json" :disabled="importing" @change="previewFile">
    <p v-if="fileBusy === 'read'" role="status">正在读取和校验文件…</p>
    <div v-if="fileBusy === 'write' && pending" class="workflow">
      <progress aria-label="原文导入进度" :value="written" :max="pending.entries.length"></progress>
      <p class="muted">处理中 {{ written }} / {{ pending.entries.length }} 条</p>
    </div>
    <template v-if="pending">
      <h2>导入预览</h2><p>{{ pending.name }} · {{ pending.entries.length }} 条</p>
      <ul><li v-for="(item, index) in pending.entries.slice(0, 5)" :key="index" class="raw-text">{{ item.raw }}</li></ul>
      <button type="button" :disabled="importing" @click="confirmImport">确认导入原文</button>
      <button type="button" class="secondary" :disabled="importing" @click="pending = undefined">取消</button>
    </template>
    <p v-if="message" role="status">{{ message }}</p>
  </details>
  <details class="panel workflow" @toggle="batchOpen = ($event.currentTarget as HTMLDetailsElement).open">
    <summary>批量 AI 整理</summary>
    <p>勾选最多 20 条待整理或失败的原文。请只复制允许发送给外部工具的内容。</p>
    <p>已选 {{ chosen.length }} / 20 条</p>
    <template v-if="chosen.length">
      <label>批量整理提示词<textarea :value="prompt" readonly rows="5" /></label>
      <label>批量候选 JSON<textarea v-model="aiJson" rows="5" :disabled="importing" @input="preview = undefined" /></label>
      <button type="button" :disabled="importing || !aiJson.trim()" @click="previewBatch">预览批量候选</button>
    </template>
    <template v-if="preview">
      <ul>
        <li v-for="entry in chosen" :key="entry.id"><span class="raw-text" lang="ja">{{ entry.raw }}</span>
          <ul><li v-for="(candidate, index) in preview.get(entry.id)" :key="index" lang="ja">{{ candidate.expression }}</li></ul>
        </li>
      </ul>
      <button type="button" :disabled="importing" @click="saveBatch">保存为待确认草稿</button>
    </template>
    <p v-if="batchMessage" role="status">{{ batchMessage }}</p>
  </details>
  <p v-if="failed" role="alert">无法读取收件箱。</p>
  <p v-else-if="!result">读取中…</p>
  <p v-else-if="!result.total" class="panel inbox-row">收件箱为空。可先保存一条日语内容。</p>
  <template v-else>
    <article v-for="entry of result.entries" :key="entry.id" class="panel inbox-row">
      <div class="metadata"><span>{{ status[entry.status] }}</span><time :datetime="entry.createdAt">{{ new Date(entry.createdAt).toLocaleString() }}</time></div>
      <p lang="ja" class="raw-text">{{ entry.raw }}</p>
      <p v-if="entry.source" class="muted">{{ entry.source }}</p>
      <label v-if="batchOpen && ['pending', 'failed'].includes(entry.status)" class="check">
        <input type="checkbox" :checked="chosen.some(row => row.id === entry.id)"
          :disabled="importing || (chosen.length >= 20 && !chosen.some(row => row.id === entry.id))" @change="toggle(entry)">加入 AI 批次
      </label>
      <RouterLink v-if="entry.status !== 'filed'" :to="'/inbox/' + entry.id">整理这条原文</RouterLink>
    </article>
    <div v-if="result.total > pageSize" class="pager">
      <button class="secondary" type="button" :disabled="page === 0" @click="page--">上一页</button>
      <span>第 {{ page + 1 }} 页 / 共 {{ Math.ceil(result.total / pageSize) }} 页</span>
      <button class="secondary" type="button" :disabled="(page + 1) * pageSize >= result.total" @click="page++">下一页</button>
    </div>
  </template>
</template>
