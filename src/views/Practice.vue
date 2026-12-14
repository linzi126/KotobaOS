<script setup lang="ts">
import LocalSpeech from '../components/LocalSpeech.vue'
import RubyText from '../components/RubyText.vue'
import { rubyFor } from '../data/ruby'
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { db } from '../data/db'
import { answerHints } from '../data/dictation'
import { itemsWithTags, listTags, tagScope } from '../data/tags'
import { assessRetell, listeningModes, makePractice, practiceExamples, practiceModes, recordPractice, usesPracticeExamples, type PracticeMode } from '../data/practice'
import type { KnowledgeItem, RetellAssessment } from '../data/model'

const route = useRoute()
const listeningOnly = computed(() => route.path === '/dictation/modes')
const tag = computed(() => typeof route.query.tag === 'string' ? route.query.tag : '')
const extraTags = computed(() => {
  const incoming = route.query.extraTag
  return (Array.isArray(incoming) ? incoming : [incoming]).filter((id): id is string => typeof id === 'string' && Boolean(id))
})
const generalMode = ref<PracticeMode>('zhRecall')
const listeningMode = ref<PracticeMode>('wordDictation')
const mode = computed({
  get: () => listeningOnly.value ? listeningMode.value : generalMode.value,
  set: (value: PracticeMode) => { (listeningOnly.value ? listeningMode : generalMode).value = value },
})
const item = ref<KnowledgeItem>()
const response = ref('')
const usedHints = ref(0)
const assessment = ref<RetellAssessment | ''>('')
const savedAssessment = ref<RetellAssessment | ''>('')
const result = ref<Awaited<ReturnType<typeof recordPractice>>>()
const error = ref('')
const busy = ref(false)
const examples = ref<string[]>([])
const question = computed(() => item.value && makePractice(item.value, mode.value, examples.value))
const hints = computed(() => answerHints(question.value?.answers[0] || ''))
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
  usedHints.value = 0
  assessment.value = savedAssessment.value = ''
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
  if (!item.value || !question.value || busy.value || result.value) return
  busy.value = true
  error.value = ''
  const request = generation
  try {
    const saved = await recordPractice(item.value.id, mode.value, response.value, db, { hints: usedHints.value, expected: question.value })
    if (request === generation) result.value = saved
  } catch (cause) {
    if (request === generation) error.value = cause instanceof Error && cause.message === '题目已更新或答案为空。'
      ? '素材已变化，请重新选择题型。当前输入仍保留。'
      : '作答未保存，请重试。'
  } finally {
    if (request === generation) busy.value = false
  }
}

async function saveAssessment() {
  if (!result.value || !assessment.value || busy.value) return
  const request = generation
  const value = assessment.value
  busy.value = true
  error.value = ''
  try {
    await assessRetell(result.value.attemptId, value)
    if (request === generation) savedAssessment.value = value
  } catch {
    if (request === generation) error.value = '自评未保存，请重试。'
  } finally {
    if (request === generation) busy.value = false
  }
}

watch([listeningOnly, mode, tag, extraTags], () => load(true), { immediate: true })
</script>

<template>
  <div class="page-heading">
    <h1>{{ listeningOnly ? '进阶听写' : '专项练习' }}</h1>
    <div class="page-actions">
      <RouterLink v-if="listeningOnly" :to="{ path: '/practice', query: route.query }">全部专项练习</RouterLink>
      <RouterLink v-else :to="{ path: '/dictation/modes', query: route.query }">进阶听写</RouterLink>
    </div>
  </div>
  <section class="panel">
    <label>题型<select v-model="mode"><option v-for="(label, key) in (listeningOnly ? listeningModes : practiceModes)" :key="key" :value="key">{{ label }}</option></select></label>
    <p v-if="error" class="notice" role="alert">{{ error }}</p>
    <form v-if="question" @submit.prevent="submit">
      <h2 class="raw-text">{{ question.prompt }}</h2>
      <LocalSpeech v-if="question.audio && !result" :text="question.audio" />
      <label>{{ mode === 'retell' ? '你的日语复述' : '你的答案' }}<textarea v-model="response" :disabled="busy || Boolean(result)" /></label>
      <div v-if="hints.length && !result">
        <button v-if="usedHints < hints.length" class="secondary" type="button" :disabled="busy" @click="usedHints++">显示{{ usedHints ? '下一条' : '' }}提示</button>
        <ul v-if="usedHints" aria-label="已显示提示" aria-live="polite">
          <li v-for="hint in hints.slice(0, usedHints)" :key="hint">{{ hint }}</li>
        </ul>
      </div>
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
      <div v-if="result && mode === 'retell'" class="form-grid">
        <label>复述自评
          <select v-model="assessment" :disabled="busy">
            <option value="">对照原文选择</option>
            <option value="main-points">主要信息完整</option>
            <option value="partial">遗漏部分要点</option>
            <option value="retry">需要再听一次</option>
          </select>
        </label>
        <div class="page-actions">
          <button type="button" class="secondary" :disabled="busy || !assessment || assessment === savedAssessment" @click="saveAssessment">保存自评</button>
          <p v-if="savedAssessment && assessment === savedAssessment" role="status">复述自评已保存。</p>
        </div>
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
