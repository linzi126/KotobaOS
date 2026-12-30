<script setup lang="ts">
import SectionMark from '../components/SectionMark.vue'
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import ChatAiPanel from '../components/ChatAiPanel.vue'
import DictSearch from '../components/DictSearch.vue'
import DraftCard from '../components/DraftCard.vue'
import EntryForm from '../components/EntryForm.vue'
import { chatLimit, draftPrompt, matchByText, mergeFill, parseDraftReply } from '../data/chat-ai'
import { cleanText, collectDrafts, undoCollection, parseBatch, sameText, emptyForm, type FormValue } from '../data/entries'
import { fromLookup, initialValue, prepareMany, type Draft } from '../data/prepare'
import type { LookupDetail } from '../data/lookup'
import { normalized } from '../data/search-keys'
import { preferences, savePreferences } from '../data/settings'
import { busy, drafts, message, notice, organize, preparing, progress, raw, receipt, removeDraft, uniqueDrafts } from '../quick-add'
import { entries, sceneById, scenes } from '../store'

const route = useRoute()
const presetScene = typeof route.query.scene === 'string' ? route.query.scene : ''
const manual = ref(route.query.mode === 'manual')

if (typeof route.query.q === 'string' && route.query.q.trim() && !preparing.value && !busy.value) raw.value = route.query.q.trim()
const options = () => ({ scenes: scenes.value, fallbackScenes: presetScene ? [presetScene] : preferences.lastSceneIds, source: '' })
const collected = computed(() => new Map(entries.value.map(entry => [normalized(entry.text), entry])))

const editing = ref('')
const form = ref<InstanceType<typeof EntryForm>>()
const manualInitial = emptyForm(presetScene ? [presetScene] : [...preferences.lastSceneIds])
const lineCount = computed(() => raw.value.split(/\r?\n/u).filter(line => line.trim()).length)
const locked = computed(() => busy.value || preparing.value)
const saved = computed(() => receipt.value[0])
const isJson = computed(() => /^\s*(?:\{|\[\s*\{|\x60{3})/u.test(raw.value))
const counts = computed(() => ({
  added: receipt.value.filter(row => row.status === 'added').length,
  updated: receipt.value.filter(row => row.status === 'updated').length,
  existing: receipt.value.filter(row => row.status === 'existing').length,
}))
const chatDrafts = computed(() => drafts.value.filter(draft => draft.key !== editing.value && draft.ai !== 'used').slice(0, chatLimit))
const chatPrompt = computed(() => draftPrompt(
  chatDrafts.value.map(draft => ({ text: draft.value.text })),
  scenes.value.map(scene => scene.name),
))

// 在第一次异步操作前锁住所有入口，切换页面也不会重复提交。
async function run(action: string, task: () => Promise<void>) {
  if (locked.value) return
  busy.value = true
  receipt.value = []
  message.value = ''
  notice.value = action
  try {
    await task()
  } catch (error) {
    notice.value = ''
    message.value = error instanceof Error && error.name !== 'ZodError' ? error.message : '格式或长度有误，未写入词库。请检查输入。'
  } finally {
    busy.value = false
  }
}

async function save(values: FormValue[], keys: string[] = []) {
  if (!values.length) throw new Error('没有可收录的表达。')
  const rows = values.map(row => ({ ...row, sceneIds: row.sceneIds.filter(id => sceneById.value.has(id)) }))
  const results = await collectDrafts(rows)
  receipt.value = results
  notice.value = ''
  const consumed = new Set(keys)
  drafts.value = drafts.value.filter(draft => !consumed.has(draft.key) && !rows.some(row => sameText(row.text, draft.value.text)))
  if (!drafts.value.some(draft => draft.key === editing.value)) editing.value = ''
  const last = rows.at(-1)!
  if (last.sceneIds.length) await savePreferences({ lastSceneIds: last.sceneIds }).catch(() => undefined)
}

function undo() {
  const previous = receipt.value
  void run('正在撤销…', async () => {
    await undoCollection(previous)
    notice.value = '已撤销本次收录。'
  })
}

function start(preview: boolean) {
  if (!raw.value.trim() || editing.value) return
  void run(preview ? '正在准备预览…' : '正在收录…', async () => {
    if (isJson.value) {
      const { items, invalid } = parseDraftReply(raw.value)
      if (invalid) throw new Error('部分条目缺少日语，请修正后重试。本次未收录。')
      const batch = uniqueDrafts(items.map(item => {
        const text = cleanText(item.text)
        const base = initialValue(text, options())
        return { key: crypto.randomUUID(), value: mergeFill(base, item, scenes.value, false), ai: 'used', message: '' }
      }))
      if (preview) {
        drafts.value = uniqueDrafts([...batch, ...drafts.value])
        notice.value = '仅预览，未写入词库。'
      } else {
        await save(batch.map(draft => draft.value))
      }
      raw.value = ''
      return
    }
    const lines = parseBatch(raw.value)
    if (raw.value.split(/\r?\n/u).some(line => line.trim() && !parseBatch(line).length)
      || lines.some(line => line.text.length > 500 || line.meaning.length > 1000)) {
      throw new Error('格式有误，未收录。每行需要日语（最多 500 字），可用「｜」附上中文（最多 1000 字）。')
    }
    if (preview) {
      const skipped = await organize(options())
      notice.value = '仅预览，未写入词库。' + (skipped.length ? '已有 ' + skipped.length + ' 条预览，已跳过。' : '')
      return
    }
    // 只提交输入框中的词，不能顺带收录此前留下的其他预览。
    const values: FormValue[] = []
    let ready = 0
    await prepareMany(lines, options(), (draft, index) => {
      if (lines.length > 1) notice.value = '正在收录… 已整理 ' + (++ready) + ' / ' + lines.length + ' 条'
      const prior = drafts.value.find(row => sameText(row.value.text, draft.value.text))
      values[index] = prior ? { ...prior.value, meaning: lines[index].meaning || prior.value.meaning } : draft.value
    })
    await save(values)
    raw.value = ''
  })
}

function addFromLookup(detail: LookupDetail) {
  void run('正在收录…', async () => {
    const prior = drafts.value.find(row => sameText(row.value.text, detail.word))
    const value = prior?.value ?? fromLookup(detail, options())
    await save([{ ...value, reading: detail.reading || value.reading }])
    if (sameText(raw.value, detail.word)) raw.value = ''
  })
}

function collect(list: Draft[], edited?: FormValue) {
  if (!list.length || list.some(row => !drafts.value.some(draft => draft.key === row.key))) return
  void run('正在收录…', () => save(edited ? [edited] : list.map(row => row.value), list.map(row => row.key)))
}

function saveManual(value: FormValue) {
  void run('正在收录…', async () => {
    await save([value])
    form.value?.reset({ sceneIds: value.sceneIds, source: value.source })
  })
}

function applyChat(reply: string, done: () => void, preview = false) {
  void run(preview ? '正在准备预览…' : '正在收录…', async () => {
    const { items, invalid } = parseDraftReply(reply)
    if (invalid) throw new Error('回复里有格式错误的条目，请修正后重试。本次未收录。')
    const find = matchByText(items)
    const matches = new Map<string, Draft>()
    const used = new Set<typeof items[number]>()
    // 优先匹配原文，同一个回复项最多补一条，避免同音词串用。
    for (const byReading of [false, true]) {
      for (const draft of chatDrafts.value) {
        const fill = find(byReading ? draft.value.reading : draft.value.text)
        if (!fill || used.has(fill) || matches.has(draft.key)) continue
        used.add(fill)
        matches.set(draft.key, { ...draft, value: mergeFill(draft.value, fill, scenes.value, Boolean(draft.userMeaning)), ai: 'used', message: '' })
      }
    }
    if (!matches.size) throw new Error('AI 回复与当前预览的日语未匹配，未收录。')
    if (preview) {
      drafts.value = drafts.value.map(row => matches.get(row.key) ?? row)
      notice.value = '已填入 ' + matches.size + ' 条预览，尚未写入词库。'
    } else {
      await save([...matches.values()].map(row => row.value))
    }
    if (items.length > used.size) notice.value += '已忽略 ' + (items.length - used.size) + ' 条重复或未匹配的回复。'
    done()
  })
}
</script>

<template>
  <header class="page-head">
    <SectionMark icon="plus" /><h1>收录</h1>
    <div class="segmented" role="tablist" aria-label="收录方式">
      <button type="button" role="tab" :disabled="locked" :aria-selected="!manual" :class="{ on: !manual }" @click="manual = false">自动整理</button>
      <button type="button" role="tab" :disabled="locked" :aria-selected="manual" :class="{ on: manual }" @click="manual = true">手动填写</button>
    </div>
  </header>

  <div class="feedback">
    <p v-if="message" class="notice error" role="alert">{{ message }}</p>
    <p v-if="notice" class="notice" role="status">{{ notice }}</p>
    <div v-if="saved && !locked && !message" class="notice success" role="status">
      <template v-if="receipt.length === 1">
        <strong>{{ saved.status === 'added' ? '收录成功' : saved.status === 'updated' ? '已补充已有词条' : '已在词库中，未重复添加' }}</strong>
        <span>已收录「<RouterLink :to="'/entry/' + saved.entry.id">{{ saved.entry.text }}</RouterLink>」</span>
      </template>
      <template v-else>
        <strong>收录完成</strong>
        <span>新增 {{ counts.added }} 条，补充 {{ counts.updated }} 条，已收录 {{ counts.existing }} 条</span>
        <RouterLink to="/library">查看词库</RouterLink>
      </template>
      <button v-if="counts.added || counts.updated" type="button" class="link" @click="undo">撤销本次收录</button>
    </div>
  </div>

  <template v-if="!manual">
    <section class="card">
      <form @submit.prevent="start(false)">
        <label class="field">
          <span class="label">输入日语（可以一次粘贴多行，每行一条）</span>
          <textarea v-model="raw" rows="3" lang="ja" spellcheck="false" autocomplete="off" :disabled="locked || !!editing"
            placeholder="例如：お会計お願いします｜麻烦结账" @keydown.ctrl.enter.prevent="start(false)" @keydown.meta.enter.prevent="start(false)"></textarea>
        </label>
        <div class="actions">
          <button type="submit" class="primary" :disabled="locked || !!editing || !raw.trim()">直接收录</button>
          <button type="button" class="ghost" :disabled="locked || !!editing || !raw.trim()" @click="start(true)">
            {{ preparing ? `正在整理 ${progress.done}/${progress.total}…` : '预览' }}
          </button>
        </div>
        <p class="hint">可粘贴 AI 词条 JSON。要先查看、修改或用 AI 补全，点「预览」。</p>
      </form>
    </section>
    <DictSearch v-if="lineCount <= 1 && !isJson" :query="raw" :busy="locked || !!editing" @add="addFromLookup" />

    <div v-if="drafts.length" class="section-head">
      <h2>预览 {{ drafts.length }} 条</h2>
      <button v-if="drafts.length > 1" type="button" class="primary" :disabled="locked || !!editing" @click="collect(drafts)">全部收录</button>
    </div>
    <ChatAiPanel v-if="chatDrafts.length" :prompt="chatPrompt" :count="chatDrafts.length" storage-key="kotoba-chat-reply"
      apply-label="收录 AI 结果" preview-label="预览 AI 结果" :busy="locked || !!editing" @apply="applyChat" @preview="(reply, done) => applyChat(reply, done, true)" />
    <template v-for="draft in drafts" :key="draft.key">
      <section v-if="editing === draft.key" class="card">
        <EntryForm :initial="draft.value" submit-label="收录" :busy="locked" @save="value => collect([draft], value)">
          <template #actions><button type="button" class="ghost" :disabled="locked" @click="editing = ''">取消修改</button></template>
        </EntryForm>
      </section>
      <DraftCard v-else :draft="draft" :duplicate="collected.get(normalized(draft.value.text))" :busy="locked || !!editing"
        @collect="collect([draft])" @edit="editing = draft.key" @skip="removeDraft(draft.key)" />
    </template>
  </template>
  <section v-else class="card">
    <EntryForm ref="form" :initial="manualInitial" submit-label="保存" draft-key="kotoba-add-draft" :busy="locked" @save="saveManual" />
  </section>
</template>

<style scoped>
.feedback { position: sticky; top: .5rem; z-index: 5; overflow-wrap: anywhere; }
.success { display: flex; align-items: center; gap: .35rem .8rem; flex-wrap: wrap; }
.success .link { margin-left: auto; }
</style>
