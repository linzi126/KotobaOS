<script setup lang="ts">
import { ref, watchEffect } from 'vue'
import { liveQuery } from 'dexie'
import { db } from '../data/db'
import { authoredModes, createExercise, isChoiceMode, type AuthoredMode, type SavedExercise } from '../data/authored-practice'

const props = defineProps<{ itemId: string }>()
const open = ref(false)
const mode = ref<AuthoredMode>('grammarChoice')
const prompt = ref('')
const options = ref('')
const answers = ref('')
const explanation = ref('')
const message = ref('')
const busy = ref(false)
const rows = ref<SavedExercise[]>([])

watchEffect(onCleanup => {
  if (!open.value) return
  const itemId = props.itemId
  const sub = liveQuery(() => db.table<SavedExercise>('exercises').where('itemId').equals(itemId)
    .filter(row => Boolean(row.authored)).toArray()).subscribe({
    next: value => { rows.value = value },
    error: () => { message.value = '读取自编题失败。' },
  })
  onCleanup(() => sub.unsubscribe())
})

async function save() {
  if (busy.value) return
  busy.value = true
  try {
    await createExercise({ itemId: props.itemId, mode: mode.value, prompt: prompt.value,
      options: options.value.split(/\r?\n/u), answers: answers.value.split(/\r?\n/u), explanation: explanation.value })
    prompt.value = ''
    options.value = ''
    answers.value = ''
    explanation.value = ''
    message.value = '已保存自编题。'
  } catch (error) { message.value = error instanceof Error ? error.message : '自编题保存失败。' }
  finally { busy.value = false }
}
</script>

<template>
  <details class="workflow" @toggle="open = ($event.currentTarget as HTMLDetailsElement).open">
    <summary>自编专项题</summary>
    <ul v-if="rows.length">
      <li v-for="row in rows" :key="row.id"><RouterLink :to="'/exercise/' + row.id">{{ row.prompt }}</RouterLink></li>
    </ul>
    <form @submit.prevent="save">
      <label>自编题型<select v-model="mode"><option v-for="(label, key) in authoredModes" :key="key" :value="key">{{ label }}</option></select></label>
      <label>题目<textarea v-model="prompt" required rows="2"></textarea></label>
      <label v-if="mode === 'ordering'">按正确顺序逐行填写片段<textarea v-model="options" rows="4"></textarea></label>
      <label v-if="isChoiceMode(mode)">选项（每行一个）<textarea v-model="options" rows="4"></textarea></label>
      <label v-if="mode !== 'ordering'">可接受答案（每行一个）<textarea v-model="answers" rows="2"></textarea></label>
      <label>解析<textarea v-model="explanation" rows="2"></textarea></label>
      <button :disabled="busy || !prompt.trim()">保存自编题</button>
    </form>
    <p v-if="message" role="status">{{ message }}</p>
  </details>
</template>
