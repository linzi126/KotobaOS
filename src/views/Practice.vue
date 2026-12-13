<script setup lang="ts">
import LocalSpeech from '../components/LocalSpeech.vue'
import RubyText from '../components/RubyText.vue'
import { rubyFor } from '../data/ruby'
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { db } from '../data/db'
import { itemsWithTags, listTags, tagScope } from '../data/tags'
import { makePractice, practiceExamples, practiceModes, recordPractice, usesPracticeExamples, type PracticeMode } from '../data/practice'
import type { KnowledgeItem } from '../data/model'

const route = useRoute()
const tag = computed(() => typeof route.query.tag === 'string' ? route.query.tag : '')
const extraTags = computed(() => {
  const incoming = route.query.extraTag
  return (Array.isArray(incoming) ? incoming : [incoming]).filter((id): id is string => typeof id === 'string' && Boolean(id))
})
const mode = ref<PracticeMode>('zhRecall')
const item = ref<KnowledgeItem>()
const response = ref('')
const result = ref<Awaited<ReturnType<typeof recordPractice>>>()
const error = ref('')
const busy = ref(false)
const examples = ref<string[]>([])
const question = computed(() => item.value && makePractice(item.value, mode.value, examples.value))
let offset = 0
let generation = 0

async function load(reset = false) {
  const request = ++generation
  const selectedMode = mode.value
  const selectedTags = [...new Set([tag.value, ...extraTags.value].filter(Boolean))]
  if (reset) offset = 0
  examples.value = []
  item.value = undefined
  response.value = ''
  result.value = undefined
  error.value = ''
  busy.value = true
  try {
    const selected = await db.transaction('r', ['knowledge', 'knowledgeTags', 'tags', 'examples'], async () => {
      const taxonomy = selectedTags.length ? await listTags() : []
      const tagMatches = await Promise.all(selectedTags.map(id => itemsWithTags(tagScope(id, taxonomy))))
      const wantsExamples = usesPracticeExamples(selectedMode)
      const candidates = db.knowledge.orderBy('updatedAt').reverse()
        .filter(row => tagMatches.every(ids => ids.has(row.id))
          && (wantsExamples || Boolean(makePractice(row, selectedMode))))
      if (!wantsExamples) {
        const row = await candidates.offset(offset).first()
        return row && { row, examples: [] }
      }
      let matched = 0
      for (let scanned = 0; ; scanned += 40) {
        const batch = await candidates.clone().offset(scanned).limit(40).toArray()
        for (const row of batch) {
          const sources = await practiceExamples(row.id)
          if (makePractice(row, selectedMode, sources) && matched++ === offset) return { row, examples: sources }
        }
        if (batch.length < 40) return
      }
    })
    if (request === generation) {
      examples.value = selected?.examples || []
      item.value = selected?.row
    }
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

watch([mode, tag, extraTags], () => load(true), { immediate: true })
</script>

<template>
  <div class="page-heading"><h1>专项练习</h1><p class="muted">使用知识库里的释义、读音与原文练习。</p></div>
  <section class="panel">
    <label>题型<select v-model="mode"><option v-for="(label, key) in practiceModes" :key="key" :value="key">{{ label }}</option></select></label>
    <p v-if="error" class="notice" role="alert">{{ error }}</p>
    <form v-if="question" @submit.prevent="submit">
      <h2 class="raw-text">{{ question.prompt }}</h2>
      <LocalSpeech v-if="question.audio && !result" :text="question.audio" />
      <label>你的答案<textarea v-model="response" :disabled="busy || Boolean(result)" /></label>
      <button :disabled="busy || !response.trim() || Boolean(result)">提交答案</button>
      <div v-if="result" class="notice" role="status">
        <p v-if="result.correct === null">作答已保存，可参考下方内容自评。</p>
        <p v-else>{{ result.correct ? '回答正确' : '已记录到错题' }} · 参考答案
          <template v-for="(value, index) in result.answers" :key="value">
            {{ index ? ' / ' : '' }}<RubyText v-if="item" :text="value" :parts="rubyFor(item, value)" :stage="item.stage" /><template v-else>{{ value }}</template>
          </template>
        </p>
        <p v-if="result.nextReview" class="muted">下次复习 {{ new Date(result.nextReview).toLocaleString() }}</p>
        <p v-if="result.reference && item" class="raw-text"><RubyText :text="result.reference" :parts="rubyFor(item, result.reference)" :stage="item.stage" /></p>
        <ul v-if="result.differences?.some(change => change.kind !== 'same')" aria-label="逐字差异">
          <li v-for="(change, index) in result.differences.filter(part => part.kind !== 'same')" :key="index">
            {{ change.kind === 'missing' ? '漏写 ' + change.expected : change.kind === 'extra' ? '多写 ' + change.actual : '写错 ' + change.actual + ' → ' + change.expected }}
          </li>
        </ul>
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
