<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { storyLimit, storySchema, type Entry, type Scene } from '../data/schema'
import { formatsFor } from '../data/reading-context'
import { findForm, saveStory } from '../data/stories'

const props = defineProps<{ scene: Scene; words: Entry[]; focus?: Entry }>()
const emit = defineEmits<{ saved: [] }>()
const key = 'kotoba-memory:' + props.scene.id
const blank = { title: '', body: '', genre: '', translation: '' }
const draft = reactive({ ...blank })
const message = ref('')
const busy = ref(false)
try {
  const saved = JSON.parse(localStorage.getItem(key) ?? 'null')
  if (saved) Object.assign(draft, saved)
} catch { message.value = '暂时无法读取本机草稿。' }
watch(draft, value => {
  try {
    if (value.body || value.title || value.translation) localStorage.setItem(key, JSON.stringify(value))
    else localStorage.removeItem(key)
  } catch { message.value = '本机草稿保存失败，离开前请复制原文。' }
}, { flush: 'sync' })
const hits = computed(() => props.words.flatMap(word => {
  const form = findForm(draft.body, word)
  return form && (word.kind === 'sentence' || draft.body.trim() !== form) ? [{ ...word, form }] : []
}))
const ready = computed(() => hits.value.length > 0 && hits.value.length <= storyLimit &&
  (!props.focus || hits.value.some(word => word.id === props.focus?.id)))
async function save() {
  if (!ready.value || busy.value) return
  busy.value = true
  try {
    const now = new Date().toISOString()
    const kind = draft.genre.trim() || '短文'
    const story = storySchema.parse({
      id: crypto.randomUUID(), sceneId: props.scene.id,
      title: draft.title.trim() || props.scene.name + ' · ' + kind,
      genre: '自写 · ' + kind, body: draft.body, translation: draft.translation.trim(),
      entryIds: hits.value.map(word => word.id),
      uses: hits.value.filter(word => word.form.length <= 100).map(word => ({ entryId: word.id, form: word.form })),
      skipped: [], createdAt: now, updatedAt: now,
    })
    await saveStory(story)
    Object.assign(draft, blank)
    emit('saved')
  } catch { message.value = '保存失败，原文已留在输入框中。' }
  finally { busy.value = false }
}
</script>

<template>
  <form class="card" @submit.prevent="save">
    <h2>写下「{{ scene.name }}」里的一个片段</h2>
    <p class="hint">回想当时谁在做什么，{{ focus ? '用上「' + focus.text + '」' : '用上本场景的表达' }}。也可以粘贴遇到的原文。</p>
    <fieldset :disabled="busy">
      <label>形式<input v-model="draft.genre" list="note-formats" maxlength="35" placeholder="短文">
        <datalist id="note-formats"><option v-for="kind in formatsFor(scene.name)" :key="kind" :value="kind" /></datalist>
      </label>
      <label>标题（选填）<input v-model="draft.title" maxlength="100" placeholder="例如：临时更改预约时间"></label>
      <label>日语原文<textarea v-model="draft.body" lang="ja" rows="4" maxlength="10000" required placeholder="每段、每条记录或每句对话写一行"></textarea></label>
      <label>中文对照（选填）<textarea v-model="draft.translation" rows="2" maxlength="10000" placeholder="与原文逐行对应"></textarea></label>
    </fieldset>
    <p aria-live="polite">匹配到 {{ hits.length }} 条表达 <span lang="ja">{{ hits.map(word => word.text).join('、') }}</span></p>
    <p v-if="hits.length > storyLimit" class="hint">一篇最多 {{ storyLimit }} 条，请分篇保存。</p>
    <p v-else-if="draft.body && !ready" class="hint">请在正文中用上{{ focus ? '「' + focus.text + '」' : '至少一条本场景的表达' }}。</p>
    <p v-if="message" class="notice" role="alert">{{ message }}</p>
    <button class="primary" :disabled="!ready || busy">保存片段</button>
  </form>
</template>

<style scoped>
fieldset { display: grid; grid-template-columns: 1fr 2fr; gap: .8rem; padding: 0; margin: 1rem 0; border: 0; min-width: 0; }
label { min-width: 0; }
label:nth-child(n+3) { grid-column: 1 / -1; }
</style>
