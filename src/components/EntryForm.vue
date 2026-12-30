<script setup lang="ts">
import { computed, onUnmounted, reactive, ref, watch } from 'vue'
import { appendLines, findSame, guessKind, type FormValue } from '../data/entries'
import { suggestReading } from '../data/reading'
import { lookupJlpt, type JlptEntry } from '../data/jlpt'
import { entryKinds, kindLabels, type Entry, type EntryKind } from '../data/schema'
import { draftPrompt, fillNote, mainExample, matchByText, parseDraftReply } from '../data/chat-ai'
import { scenes } from '../store'
import { mojiUrl } from '../data/moji'
import ChatAiPanel from './ChatAiPanel.vue'
import ScenePicker from './ScenePicker.vue'
import SpeakButton from './SpeakButton.vue'

const props = defineProps<{ initial: FormValue; submitLabel: string; editingId?: string; draftKey?: string; busy?: boolean }>()
const emit = defineEmits<{ save: [value: FormValue]; change: [] }>()

const form = reactive<FormValue>({ ...props.initial, sceneIds: [...props.initial.sceneIds] })
const touched = reactive({ reading: Boolean(props.initial.reading), kind: Boolean(props.editingId) })
const more = ref(Boolean(props.initial.example || props.initial.note || props.initial.source))
const duplicates = ref<Entry[]>([])
const jlpt = ref<JlptEntry>()
const chatOpen = ref(false)
const aiMessage = ref('')
const textField = ref<HTMLTextAreaElement>()

defineExpose({ reset, focus: () => textField.value?.focus() })

// 输入先保存为本机草稿，意外关闭页面也不会丢。
if (props.draftKey) {
  try {
    const draft = JSON.parse(localStorage.getItem(props.draftKey) ?? 'null') as Partial<FormValue> | null
    if (draft?.text) Object.assign(form, draft)
  } catch { /* 草稿损坏时忽略 */ }
}
watch(form, value => {
  emit('change')
  if (!props.draftKey) return
  try {
    if (value.text.trim()) localStorage.setItem(props.draftKey, JSON.stringify(value))
    else localStorage.removeItem(props.draftKey)
  } catch { /* 存储不可用时跳过草稿 */ }
}, { deep: true })

let timer: ReturnType<typeof setTimeout> | undefined
let lookup = 0
watch(() => form.text, text => {
  clearTimeout(timer)
  if (!touched.kind) form.kind = guessKind(text)
  // 换了内容就让还没返回的查询作废，否则上一个词的读音会填进下一条。
  const run = ++lookup
  timer = setTimeout(async () => {
    const value = text.trim()
    if (!value) { duplicates.value = []; jlpt.value = undefined; return }
    const same = (await findSame(value)).filter(entry => entry.id !== props.editingId)
    if (run !== lookup) return
    duplicates.value = same
    const found = await lookupJlpt(value).catch(() => undefined)
    if (run !== lookup) return
    jlpt.value = found
    if (form.kind === 'sentence' && !touched.reading) return
    const suggestion = await suggestReading(value)
    if (run !== lookup) return
    if (!touched.reading) form.reading = suggestion.reading
  }, 350)
}, { immediate: !props.editingId })
onUnmounted(() => clearTimeout(timer))

const canSave = computed(() => Boolean(form.text.trim()) && !props.busy)

function reset(keep: Partial<FormValue> = {}) {
  Object.assign(form, { text: '', reading: '', meaning: '', example: '', exampleMeaning: '', note: '', ...keep })
  touched.reading = false
  touched.kind = false
  duplicates.value = []
  aiMessage.value = ''
  if (props.draftKey) try { localStorage.removeItem(props.draftKey) } catch { /* 忽略 */ }
  textField.value?.focus()
}

function submit() {
  if (!canSave.value) return
  emit('save', { ...form, sceneIds: [...form.sceneIds] })
}

// AI 聊天补全：复制这条的提示词，粘贴回复后只填空白项，不覆盖你已经写的内容。
const chatPrompt = computed(() => draftPrompt([{ text: form.text.trim(), context: form.example.trim() }], scenes.value.map(scene => scene.name)))
function applyChat(reply: string, done: () => void, collect = false) {
  aiMessage.value = ''
  try {
    const { items, invalid } = parseDraftReply(reply)
    if (invalid) throw new Error('回复格式有误，请修正后重试。')
    const find = matchByText(items)
    const result = find(form.text) ?? (form.reading ? find(form.reading) : undefined)
    if (!result) { aiMessage.value = '回复里的日语和这条对不上，请确认复制的是这条的回复。'; return }
    if (!form.sceneIds.length) form.sceneIds = scenes.value.filter(scene => result.scenes.includes(scene.name)).map(scene => scene.id).slice(0, 2)
    if (!form.reading && result.reading) { form.reading = result.reading; touched.reading = true }
    if (!form.meaning) form.meaning = result.meaning
    if (!touched.kind && result.kind) form.kind = result.kind
    const example = mainExample(result)
    if (!form.example && example.ja) { form.example = example.ja; form.exampleMeaning = example.zh }
    else if (!form.exampleMeaning && form.example === example.ja) form.exampleMeaning = example.zh
    form.note = appendLines(form.note, fillNote(result, form.example)).slice(0, 2000)
    if (form.example || form.note) more.value = true
    aiMessage.value = collect ? '' : '已填入表单，尚未保存。'
    chatOpen.value = false
    done()
    if (collect) submit()
  } catch (error) {
    aiMessage.value = error instanceof Error ? error.message : '无法读取回复。'
  }
}

function useJlpt() {
  const entry = jlpt.value
  if (!entry) return
  form.meaning = entry.meaning
  if (!form.reading && entry.reading) { form.reading = entry.reading; touched.reading = true }
  if (!form.example && entry.example) { form.example = entry.example; form.exampleMeaning = entry.exampleMeaning; more.value = true }
  if (!form.note && entry.note) form.note = entry.note
}

function setKind(kind: EntryKind) { form.kind = kind; touched.kind = true }
</script>

<template>
  <form class="entry-form" @submit.prevent="submit" @keydown.ctrl.enter.prevent="submit" @keydown.meta.enter.prevent="submit">
    <label class="field">
      <span class="label">日语 <span class="req">*</span></span>
      <span class="with-action">
        <textarea ref="textField" v-model="form.text" rows="2" lang="ja" spellcheck="false" autocomplete="off"
          placeholder="单词、短语或句子，例如：お会計お願いします" required></textarea>
        <SpeakButton v-if="form.text.trim()" :text="form.text" label="朗读日语" />
        <a v-if="form.text.trim()" class="icon-button moji" :href="mojiUrl(form.text)" target="_blank" rel="noopener noreferrer" title="在 MOJi 辞書中查看" aria-label="在 MOJi 辞書中查看">M</a>
      </span>
    </label>
    <div v-if="duplicates.length" class="notice" role="status">
      词库里已有：
      <RouterLink v-for="entry in duplicates" :key="entry.id" :to="'/entry/' + entry.id">{{ entry.text }}<template v-if="entry.meaning">（{{ entry.meaning }}）</template></RouterLink>
      <span class="muted">{{ editingId ? '请注意同名表达。' : '只补充场景和空白项，不会重复新增。' }}</span>
    </div>

    <div class="kind-row" role="group" aria-label="类型">
      <button v-for="kind in entryKinds" :key="kind" type="button" class="chip" :class="{ on: form.kind === kind }"
        :aria-pressed="form.kind === kind" @click="setKind(kind)">{{ kindLabels[kind] }}</button>
    </div>

    <label class="field">
      <span class="label">读音</span>
      <input v-model="form.reading" lang="ja" autocomplete="off" placeholder="自动推测，可修改" @input="touched.reading = true">
    </label>

    <label class="field">
      <span class="label">中文意思</span>
      <input v-model="form.meaning" autocomplete="off" placeholder="例如：麻烦结账">
    </label>
    <p v-if="jlpt && form.meaning !== jlpt.meaning" class="hint">
      词典（{{ jlpt.note || 'JLPT' }}{{ jlpt.checked ? '' : '，自动匹配仅供参考' }}）：{{ jlpt.meaning }}
      <button type="button" class="link" @click="useJlpt">采用</button>
    </p>
    <div class="ai-row">
      <button type="button" class="ghost" :aria-expanded="chatOpen" :disabled="!form.text.trim()" @click="chatOpen = !chatOpen">AI 聊天补全</button>
      <span class="hint">复制提示词给 AI 聊天，再把回复粘贴回来，只填空白项。</span>
    </div>
    <ChatAiPanel v-if="chatOpen && form.text.trim()" compact :prompt="chatPrompt" :count="1" storage-key="kotoba-chat-form-reply"
      :busy="busy" :apply-label="editingId ? '填入表单' : '收录 AI 结果'" :preview-label="editingId ? undefined : '填入表单'"
      @apply="(reply, done) => applyChat(reply, done, !editingId)" @preview="applyChat" />
    <p v-if="aiMessage" class="hint" role="status">{{ aiMessage }}</p>

    <fieldset class="field">
      <legend class="label">场景</legend>
      <ScenePicker v-model="form.sceneIds" />
    </fieldset>

    <details :open="more" @toggle="more = ($event.target as HTMLDetailsElement).open">
      <summary>原句、备注和来源</summary>
      <label class="field">
        <span class="label">遇到时的原句 / 例句</span>
        <textarea v-model="form.example" rows="2" lang="ja" placeholder="原句里含有这个词时，复习会出填空题"></textarea>
      </label>
      <label class="field">
        <span class="label">原句的中文</span>
        <input v-model="form.exampleMeaning" autocomplete="off">
      </label>
      <label class="field">
        <span class="label">备注</span>
        <textarea v-model="form.note" rows="2" placeholder="语气、对谁说、易错点……"></textarea>
      </label>
      <label class="field">
        <span class="label">来源</span>
        <input v-model="form.source" autocomplete="off" placeholder="例如：公司会议、MOJi、Yahoo 新闻">
      </label>
    </details>

    <div class="actions sticky-actions">
      <button type="submit" class="primary" :disabled="!canSave">{{ submitLabel }}</button>
      <slot name="actions" />
    </div>
  </form>
</template>
