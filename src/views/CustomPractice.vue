<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { db } from '../data/db'
import { submitExercise, type SavedExercise } from '../data/authored-practice'
import LocalSpeech from '../components/LocalSpeech.vue'
import RubyText from '../components/RubyText.vue'
import { rubyFor } from '../data/ruby'
import type { KnowledgeItem } from '../data/model'

const route = useRoute()
const question = ref<SavedExercise>()
const item = ref<KnowledgeItem>()
const response = ref('')
const remaining = ref<{ index: number; text: string }[]>([])
const arrangement = ref<typeof remaining.value>([])
const result = ref<Awaited<ReturnType<typeof submitExercise>>>()
const error = ref('')
const loading = ref(true)
const busy = ref(false)
const format = computed(() => question.value?.authored?.format)

watch(() => route.params.id, async (id, _, onCleanup) => {
  let active = true
  onCleanup(() => { active = false })
  loading.value = true
  question.value = undefined
  response.value = ''
  error.value = ''
  arrangement.value = []
  result.value = undefined
  try {
    const row = await db.table<SavedExercise>('exercises').get(String(id))
    const owner = row && await db.knowledge.get(row.itemId)
    if (!active) return
    if (!row?.authored || !owner) throw new Error('找不到该练习。')
    const options = row.authored.options.map((text, index) => ({ index, text }))
    for (let index = options.length - 1; index > 0; index--) {
      const position = Math.floor(Math.random() * (index + 1))
      const previous = options[index]
      options[index] = options[position]
      options[position] = previous
    }
    if (row.authored.format === 'order' && options.every((part, index) => part.text === row.authored?.options[index])) {
      const different = options.findIndex(part => part.text !== options[0].text)
      if (different > 0) [options[0], options[different]] = [options[different], options[0]]
    }
    remaining.value = options
    question.value = row
    item.value = owner
  } catch { if (active) error.value = '找不到该练习。' }
  finally { if (active) loading.value = false }
}, { immediate: true })

async function submit() {
  const id = question.value?.id
  if (!id || busy.value || result.value) return
  busy.value = true
  error.value = ''
  try {
    const value = await submitExercise(id, format.value === 'order' ? arrangement.value.map(part => part.text) : response.value)
    if (question.value?.id === id) result.value = value
  } catch (cause) { if (question.value?.id === id) error.value = cause instanceof Error ? cause.message : '作答保存失败。' }
  finally { busy.value = false }
}
</script>

<template>
  <div class="page-heading"><h1>自编专项练习</h1></div>
  <p v-if="loading">读取中…</p>
  <p v-if="error" role="alert">{{ error }}</p>
  <section v-if="question && item" class="panel">
    <form @submit.prevent="submit">
      <h2><RubyText :text="question.prompt" :parts="rubyFor(item, question.prompt)" :stage="item.stage" /></h2>
      <LocalSpeech v-if="question.authored?.audio && !result" :text="question.authored.audio" />
      <fieldset :disabled="busy || Boolean(result)">
        <template v-if="format === 'order'">
          <p class="muted">按正确顺序点击片段。点击已选片段可移回。</p>
          <div class="scene-picker" aria-label="待选片段">
            <button v-for="part in remaining" :key="part.index" class="secondary" type="button"
              @click="arrangement.push(part); remaining = remaining.filter(value => value.index !== part.index)">{{ part.text }}</button>
          </div>
          <div class="scene-picker" aria-label="已排列片段">
            <button v-for="part in arrangement" :key="part.index" type="button"
              @click="remaining.push(part); arrangement = arrangement.filter(value => value.index !== part.index)">{{ part.text }}</button>
          </div>
        </template>
        <template v-else-if="format === 'choice'">
          <label v-for="option in remaining" :key="option.index" class="check">
            <input v-model="response" type="radio" name="answer" :value="option.text">{{ option.text }}
          </label>
        </template>
        <label v-else>你的答案<textarea v-model="response" required /></label>
        <button :disabled="format === 'order' ? Boolean(remaining.length) : !response.trim()">提交自编题答案</button>
      </fieldset>
    </form>
    <div v-if="result" class="notice" role="status">
      <p>{{ result.correct ? '回答正确' : '已记录到错题' }} · {{ result.reference }}</p>
      <p v-if="result.explanation"><RubyText :text="result.explanation" :parts="rubyFor(item, result.explanation)" :stage="item.stage" /></p>
    </div>
    <RouterLink :to="{ path: '/library', query: { item: item.id } }">返回关联词条</RouterLink>
  </section>
</template>
