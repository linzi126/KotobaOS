<script setup lang="ts">
import SectionMark from '../components/SectionMark.vue'
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import ChatAiPanel from '../components/ChatAiPanel.vue'
import DictSearch from '../components/DictSearch.vue'
import DraftCard from '../components/DraftCard.vue'
import EntryForm from '../components/EntryForm.vue'
import { chatLimit, draftPrompt, matchByText, mergeFill, parseDraftReply } from '../data/chat-ai'
import { confirmDraft, emptyForm, type FormValue } from '../data/entries'
import { prepareMany, prepareOne, type Draft } from '../data/prepare'
import type { LookupDetail } from '../data/lookup'
import { preferences, savePreferences } from '../data/settings'
import { sceneById, scenes } from '../store'

const route = useRoute()
const presetScene = typeof route.query.scene === 'string' ? route.query.scene : ''
const manual = ref(route.query.mode === 'manual')

// 输入和待确认的草稿都先存到本机，刷新或切走页面也不会丢。
const inputKey = 'kotoba-quick-input'
const draftsKey = 'kotoba-quick-drafts'
function read<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback } catch { return fallback }
}
function write(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* 存储不可用时只在本页有效 */ }
}
const raw = ref<string>(typeof route.query.q === 'string' && route.query.q.trim() ? route.query.q.trim() : read(inputKey, ''))
const drafts = ref<Draft[]>(read(draftsKey, []))
watch(raw, value => write(inputKey, value))
watch(drafts, value => write(draftsKey, value), { deep: true })

const preparing = ref(false)
const progress = ref({ done: 0, total: 0 })
const busy = ref(false)
const editing = ref('')
const message = ref('')
const saved = ref<{ id: string; text: string; merged: boolean }[]>([])
const lineCount = computed(() => raw.value.split(/\r?\n/u).filter(line => line.trim()).length)
const known = (ids: string[]) => ids.filter(id => sceneById.value.has(id))

async function organize() {
  if (!raw.value.trim() || preparing.value) return
  preparing.value = true
  message.value = ''
  const text = raw.value
  const slots: (Draft | undefined)[] = []
  const before = drafts.value.length
  progress.value = { done: 0, total: lineCount.value }
  try {
    await prepareMany(text, {
      scenes: scenes.value,
      fallbackScenes: presetScene ? [presetScene] : preferences.lastSceneIds,
      source: '',
    }, (draft, index) => {
      slots[index] = draft
      progress.value.done++
      drafts.value = [...drafts.value.slice(0, before), ...slots.filter((item): item is Draft => Boolean(item))]
    })
    raw.value = ''
  } catch (error) {
    message.value = '整理失败，输入已保留：' + (error instanceof Error ? error.message : '未知错误')
  } finally {
    preparing.value = false
  }
}

// 从词典查询结果加入确认卡。
async function addFromLookup(detail: LookupDetail) {
  const draft = await prepareOne({ text: detail.word, meaning: '' }, {
    scenes: scenes.value, fallbackScenes: presetScene ? [presetScene] : preferences.lastSceneIds, source: '',
  })
  if (detail.reading) draft.value.reading = detail.reading
  drafts.value = [...drafts.value, draft]
  if (raw.value.trim() === detail.word) raw.value = ''
}

function remove(key: string) {
  drafts.value = drafts.value.filter(draft => draft.key !== key)
  if (editing.value === key) editing.value = ''
}

async function confirm(draft: Draft, value: FormValue = draft.value) {
  busy.value = true
  message.value = ''
  try {
    const result = await confirmDraft({ ...value, sceneIds: known(value.sceneIds) }, draft.duplicate?.id)
    saved.value = [{ id: result.entry.id, text: result.entry.text, merged: result.merged }, ...saved.value].slice(0, 20)
    remove(draft.key)
    if (value.sceneIds.length) await savePreferences({ lastSceneIds: known(value.sceneIds) }).catch(() => undefined)
  } catch (error) {
    message.value = '「' + value.text + '」没有保存：' + (error instanceof Error ? error.message : '未知错误')
  } finally {
    busy.value = false
  }
}

async function confirmAll() {
  for (const draft of [...drafts.value]) {
    if (editing.value === draft.key) continue
    await confirm(draft)
    if (message.value) break
  }
}

// —— 用 AI 聊天补全：复制提示词，粘贴回复 ——
const chatDrafts = computed(() => drafts.value.filter(draft => draft.key !== editing.value && draft.ai !== 'used').slice(0, chatLimit))
const chatPrompt = computed(() => draftPrompt(
  chatDrafts.value.map(draft => ({ text: draft.value.text })),
  scenes.value.map(scene => scene.name),
))
const chatMessage = ref('')
function applyChat(reply: string, done: () => void) {
  chatMessage.value = ''
  try {
    const { items, invalid } = parseDraftReply(reply)
    const find = matchByText(items)
    let filled = 0
    drafts.value = drafts.value.map(draft => {
      // AI 有时把汉字改写成假名，原文对不上时再用读音配对。
      const fill = find(draft.value.text) ?? (draft.value.reading ? find(draft.value.reading) : undefined)
      if (!fill || draft.key === editing.value) return draft
      filled++
      return { ...draft, value: mergeFill(draft.value, fill, scenes.value, Boolean(draft.userMeaning)), ai: 'used', message: '' }
    })
    const missed = items.length - filled
    chatMessage.value = `已填入 ${filled} 条，请核对后确认。` + (missed > 0 ? `有 ${missed} 条和待确认的日语对不上，已忽略。` : '') + (invalid ? `${invalid} 条格式不对，已忽略。` : '')
    if (filled) done()
  } catch (error) {
    chatMessage.value = error instanceof Error ? error.message : '无法读取回复。'
  }
}

// —— 手动填写 ——
const form = ref<InstanceType<typeof EntryForm>>()
const manualInitial = emptyForm(presetScene ? [presetScene] : [...preferences.lastSceneIds])
async function saveManual(value: FormValue) {
  busy.value = true
  message.value = ''
  try {
    const result = await confirmDraft({ ...value, sceneIds: known(value.sceneIds) })
    saved.value = [{ id: result.entry.id, text: result.entry.text, merged: false }, ...saved.value].slice(0, 20)
    form.value?.reset({ sceneIds: value.sceneIds, source: value.source })
    await savePreferences({ lastSceneIds: known(value.sceneIds) }).catch(() => undefined)
  } catch (error) {
    message.value = '保存失败，输入已保留：' + (error instanceof Error ? error.message : '未知错误')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <header class="page-head">
    <SectionMark icon="plus" /><h1>收录</h1>
    <div class="segmented" role="tablist" aria-label="收录方式">
      <button type="button" role="tab" :aria-selected="!manual" :class="{ on: !manual }" @click="manual = false">自动整理</button>
      <button type="button" role="tab" :aria-selected="manual" :class="{ on: manual }" @click="manual = true">手动填写</button>
    </div>
  </header>

  <p v-if="saved.length" class="notice success" role="status">
    已收录「<RouterLink :to="'/entry/' + saved[0].id">{{ saved[0].text }}</RouterLink>」{{ saved[0].merged ? '（合并到已有表达）' : '' }}<template v-if="saved.length > 1">，本次共 {{ saved.length }} 条</template>。
  </p>
  <p v-if="message" class="notice error" role="alert">{{ message }}</p>

  <template v-if="!manual">
    <section class="card">
      <form @submit.prevent="organize">
        <label class="field">
          <span class="label">输入日语（可以一次粘贴多行，每行一条）</span>
          <textarea v-model="raw" rows="3" lang="ja" spellcheck="false" autocomplete="off" :disabled="preparing"
            placeholder="例如：お会計お願いします" @keydown.ctrl.enter.prevent="organize" @keydown.meta.enter.prevent="organize"></textarea>
        </label>
        <div class="actions">
          <button type="submit" class="primary" :disabled="preparing || !raw.trim()">
            {{ preparing ? `正在整理 ${progress.done}/${progress.total}…` : '整理' }}
          </button>
        </div>
        <p class="hint">自动补读音、类型、场景、中文意思和例句。查不到的，可以再交给 AI 聊天补全。</p>
      </form>
    </section>

    <DictSearch v-if="lineCount <= 1" :query="raw" @add="addFromLookup" />

    <div v-if="drafts.length" class="section-head">
      <h2>待确认 {{ drafts.length }} 条</h2>
      <button v-if="drafts.length > 1" type="button" class="primary" :disabled="busy || preparing" @click="confirmAll">全部确认</button>
    </div>
    <ChatAiPanel v-if="chatDrafts.length" :prompt="chatPrompt" :count="chatDrafts.length" storage-key="kotoba-chat-reply"
      apply-label="填入确认卡" :busy="busy" @apply="applyChat" />
    <p v-if="chatMessage" class="notice" role="status">{{ chatMessage }}</p>
    <template v-for="draft in drafts" :key="draft.key">
      <section v-if="editing === draft.key" class="card">
        <EntryForm :initial="draft.value" submit-label="确认收录" :busy="busy" @save="value => confirm(draft, value)">
          <template #actions><button type="button" class="ghost" @click="editing = ''">取消修改</button></template>
        </EntryForm>
      </section>
      <DraftCard v-else :draft="draft" :busy="busy" @confirm="confirm(draft)" @edit="editing = draft.key" @skip="remove(draft.key)" />
    </template>
  </template>

  <section v-else class="card">
    <EntryForm ref="form" :initial="manualInitial" submit-label="保存" draft-key="kotoba-add-draft" :busy="busy" @save="saveManual" />
  </section>
</template>
