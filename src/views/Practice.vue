<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { db } from '../data/db'
import { makePractice, practiceModes, recordPractice, type PracticeMode } from '../data/practice'
import type { KnowledgeItem } from '../data/model'

const route = useRoute()
const tag = computed(() => typeof route.query.tag === 'string' ? route.query.tag : '')
const mode = ref<PracticeMode>('zhRecall')
const item = ref<KnowledgeItem>()
const response = ref('')
const result = ref<Awaited<ReturnType<typeof recordPractice>>>()
const error = ref('')
const busy = ref(false)
const question = computed(() => item.value && makePractice(item.value, mode.value))
let offset = 0
let generation = 0

async function load(reset = false) {
  const request = ++generation
  const selectedMode = mode.value
  const selectedTag = tag.value
  if (reset) offset = 0
  item.value = undefined
  response.value = ''
  result.value = undefined
  error.value = ''
  busy.value = true
  try {
    const selected = await db.transaction('r', ['knowledge', 'knowledgeTags'], async () => {
      const tags = selectedTag ? new Set((await db.table('knowledgeTags').where('tagId').equals(selectedTag).toArray()).map(row => row.itemId)) : undefined
      return db.knowledge.orderBy('updatedAt').reverse()
        .filter(row => (!tags || tags.has(row.id)) && Boolean(makePractice(row, selectedMode)))
        .offset(offset).first()
    })
    if (request === generation) item.value = selected
  } catch {
    if (request === generation) error.value = '无法读取练习。'
  } finally {
    if (request === generation) busy.value = false
  }
}

async function submit() {
  if (!item.value || busy.value || result.value) return
  busy.value = true
  error.value = ''
  const request = generation
  try {
    const saved = await recordPractice(item.value.id, mode.value, response.value)
    if (request === generation) result.value = saved
  } catch {
    if (request === generation) error.value = '作答未保存，请重试。'
  } finally {
    if (request === generation) busy.value = false
  }
}

watch([mode, tag], () => load(true), { immediate: true })
</script>

<template>
  <div class="page-heading"><h1>专项练习</h1><p class="muted">使用知识库里的释义、读音与原文练习。</p></div>
  <section class="panel">
    <label>题型<select v-model="mode"><option v-for="(label, key) in practiceModes" :key="key" :value="key">{{ label }}</option></select></label>
    <p v-if="error" class="notice" role="alert">{{ error }}</p>
    <form v-if="question" @submit.prevent="submit">
      <h2 class="raw-text">{{ question.prompt }}</h2>
      <label>你的答案<textarea v-model="response" :disabled="busy || Boolean(result)" /></label>
      <button :disabled="busy || !response.trim() || Boolean(result)">提交答案</button>
      <div v-if="result" class="notice" role="status">
        <p v-if="result.correct === null">表达已保存，可参考原文自行检查。</p>
        <p v-else>{{ result.correct ? '回答正确' : '已记录到错题' }} · 参考答案 {{ result.answers.join(' / ') }}</p>
        <p v-if="result.correct === null && item?.context" class="raw-text" lang="ja">{{ item.context }}</p>
      </div>
      <button class="secondary" type="button" :disabled="busy" @click="offset++; load()">下一题</button>
    </form>
    <p v-else-if="busy">正在读取…</p>
    <div v-else-if="!error">
      <p>{{ offset ? '已到本组末尾。' : '当前知识库没有适用素材。' }}</p>
      <button v-if="offset" type="button" class="secondary" @click="load(true)">从头练习</button>
      <RouterLink v-else to="/library">查看知识库</RouterLink>
    </div>
  </section>
</template>
