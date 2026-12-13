<script setup lang="ts">
import { ref, watchEffect } from 'vue'
import { liveQuery } from 'dexie'
import { db } from '../data/db'
import { commonMistakeReasons, nextMistakeVariant, saveRetest, variantForMistake, type Variant } from '../data/retest'

type Entry = { id: string; category: string; expression: string; answer: string; expected: string; due?: string; createdAt: string; retests: number; reason: string }
const rows = ref<Entry[]>()
const failed = ref(false)
const active = ref<{ id: string; variant?: Variant }>()
const response = ref('')
const answer = ref('')
const busy = ref(false)

const page = ref(0)
const pageSize = 20
const category = ref('')
const categories = ref<string[]>([])
const hasNext = ref(false)
const reasonMessage = ref('')
const queueOpen = ref(false)
const queued = ref<Awaited<ReturnType<typeof nextMistakeVariant>>>()
const queueResponse = ref('')
const queueStatus = ref('')
const queueDone = ref(false)
const reasons = ref<[string, number][]>([])
let seen = new Set<string>()

async function selectQueue(reset = false) {
  if (busy.value) return
  if (reset) seen = new Set<string>()
  queueOpen.value = true
  queueStatus.value = ''
  queueResponse.value = ''
  queueDone.value = false
  queued.value = undefined
  active.value = undefined
  answer.value = ''
  busy.value = true
  try {
    queued.value = await nextMistakeVariant(category.value, seen)
    reasons.value = await commonMistakeReasons(category.value)
    if (!queued.value) queueStatus.value = '最近的错题中没有可用的未完成变式。'
  } catch { queueStatus.value = '无法读取专项复测队列。' }
  finally { busy.value = false }
}

async function submitQueue() {
  const current = queued.value
  if (!current || busy.value || queueDone.value) return
  busy.value = true
  try {
    const correct = await saveRetest(current.id, current.variant, queueResponse.value)
    queueDone.value = true
    seen.add(current.itemId)
    queueStatus.value = (correct ? '正确。' : '有差异。') + ' 参考：' + current.variant.answer
  } catch (error) { queueStatus.value = error instanceof Error ? error.message : '复测保存失败。' }
  finally { busy.value = false }
}

function filter() {
  page.value = 0
  active.value = undefined
  answer.value = ''
  reasonMessage.value = ''
  queueOpen.value = false
}

async function saveReason(id: string, event: SubmitEvent) {
  const data = new FormData(event.currentTarget as HTMLFormElement)
  try {
    const count = await db.table('mistakes').update(id, { reason: String(data.get('reason') || '').trim() })
    reasonMessage.value = count ? '已保存错题原因。' : '该错题已不存在。'
  } catch { reasonMessage.value = '保存错题原因失败。' }
}

async function open(id: string) {
  busy.value = true
  queueOpen.value = false
  answer.value = ''
  response.value = ''
  try { active.value = { id, variant: await variantForMistake(id) } }
  catch { answer.value = '无法读取复测题。' }
  finally { busy.value = false }
}

async function submit() {
  if (!active.value?.variant || busy.value || answer.value) return
  const { id, variant } = active.value
  busy.value = true
  try {
    const correct = await saveRetest(id, variant, response.value)
    answer.value = (correct ? '正确。' : '有差异。') + ' 参考：' + variant.answer
  } catch (error) { answer.value = error instanceof Error ? error.message : '复测保存失败。' }
  finally { busy.value = false }
}

watchEffect(onCleanup => {
  const offset = page.value * pageSize
  const selected = category.value
  const subscription = liveQuery(async () => {
    const table = db.table('mistakes')
    const collection = selected
      ? table.where('[category+createdAt]').between([selected, ''], [selected, '\uffff'], true, true).reverse()
      : table.orderBy('createdAt').reverse()
    const [available, mistakes] = await Promise.all([
      table.orderBy('category').uniqueKeys(),
      collection.offset(offset).limit(pageSize + 1).toArray(),
    ])
    const rows = await Promise.all(mistakes.slice(0, pageSize).map(async mistake => {
      const [item, attempt] = await Promise.all([db.knowledge.get(mistake.itemId), db.table('attempts').get(mistake.attemptId)])
      const exercise = attempt && await db.table('exercises').get(attempt.exerciseId)
      const card = exercise && await db.table('cards').where('[itemId+mode]').equals([mistake.itemId, exercise.mode]).first()
      return {
        id: mistake.id, category: mistake.category, expression: item?.expression || '', answer: attempt?.response || '',
        expected: exercise?.authored?.reference || exercise?.answers.join(' / ') || '', due: card?.due, createdAt: mistake.createdAt,
        retests: mistake.retestIds.length, reason: mistake.reason,
      }
    }))
    return { rows, available: available.filter((key): key is string => typeof key === 'string'), hasNext: mistakes.length > pageSize }
  }).subscribe({
    next: value => {
      rows.value = value.rows
      categories.value = value.available
      hasNext.value = value.hasNext
      failed.value = false
    },
    error: () => { failed.value = true },
  })
  onCleanup(() => subscription.unsubscribe())
})
</script>

<template>
  <div class="page-heading"><h1>错题记录</h1><RouterLink to="/study">返回学习中心</RouterLink></div>
  <label v-if="categories.length" for="mistake-category">按错误类型查看</label>
  <select v-if="categories.length" id="mistake-category" v-model="category" :disabled="busy" @change="filter">
    <option value="">全部错误</option><option v-for="label in categories" :key="label" :value="label">{{ label }}</option>
  </select>
  <p v-if="failed" role="alert">无法读取错题。</p>
  <p v-else-if="!rows">读取中…</p>
  <p v-else-if="!rows.length" class="panel">当前没有匹配的错题。</p>
  <template v-else>
    <button class="secondary workflow" type="button" :disabled="busy" @click="selectQueue(true)">开始同类错题专项</button>
    <section v-if="queueOpen" class="panel workflow">
      <h2>错题专项复测</h2>
      <ul v-if="reasons.length" aria-label="常见已记录错因">
        <li v-for="[reason, count] in reasons" :key="reason">{{ reason }} · {{ count }} 次</li>
      </ul>
      <form v-if="queued" @submit.prevent="submitQueue">
        <p lang="ja">{{ queued.variant.prompt }}</p>
        <label>专项复测答案<input v-model="queueResponse" :disabled="busy || queueDone" lang="ja" required></label>
        <button :disabled="busy || queueDone || !queueResponse.trim()">提交专项复测</button>
      </form>
      <p v-if="queueStatus" role="status">{{ queueStatus }}</p>
      <button v-if="queueDone" class="secondary" :disabled="busy" type="button" @click="selectQueue()">下一道变式</button>
      <button class="secondary" type="button" :disabled="busy" @click="queueOpen = false">关闭专项</button>
    </section>
    <p class="muted">忘记的卡片按 FSRS 的重学时间回到队列。</p>
    <article v-for="row in queueOpen ? [] : rows" :key="row.id" class="panel inbox-row">
      <div class="metadata"><span>{{ row.category }}</span><time :datetime="row.createdAt">{{ new Date(row.createdAt).toLocaleString() }}</time></div>
      <template v-if="active?.id !== row.id || !active.variant || answer">
        <h2 lang="ja">{{ row.expression }}</h2>
        <p>你的作答：{{ row.answer || '未输入' }}</p>
        <p>参考：{{ row.expected }}</p>
      </template>
      <details v-if="active?.id !== row.id || !active.variant || answer" class="workflow">
        <summary>错题原因{{ row.reason ? '（已记录）' : '' }}</summary>
        <form @submit.prevent="saveReason(row.id, $event)">
          <label>错题原因<textarea name="reason" :value="row.reason" rows="2"></textarea></label>
          <button type="submit" class="secondary">保存错题原因</button>
        </form>
      </details>
      <p v-if="row.due" class="muted">下次到期 {{ new Date(row.due).toLocaleString() }}</p>
      <p class="muted">已完成 {{ row.retests }} 次变式复测</p>
      <button type="button" class="secondary" :disabled="busy" @click="open(row.id)">开始变式复测</button>
      <template v-if="active?.id === row.id">
        <form v-if="active.variant" @submit.prevent="submit">
          <p lang="ja">{{ active.variant.prompt }}</p>
          <label>{{ active.variant.mode === 'context-cloze' ? '填写句中缺少的日语' : '根据假名写出原表达' }}
            <input v-model="response" lang="ja" :disabled="busy || Boolean(answer)" required>
          </label>
          <button type="submit" :disabled="busy || Boolean(answer) || !response.trim()">核对复测</button>
        </form>
        <p v-else class="muted">暂无未做过的变式，可在知识整理时补充例句和假名。</p>
      </template>
    </article>
  </template>
  <nav v-if="!queueOpen && (page || hasNext)" class="pager" aria-label="错题分页">
    <button type="button" class="secondary" :disabled="!page" @click="page--; active = undefined">上一页</button>
    <span>第 {{ page + 1 }} 页</span>
    <button type="button" class="secondary" :disabled="!hasNext" @click="page++; active = undefined">下一页</button>
  </nav>
  <p v-if="reasonMessage" role="status" class="notice">{{ reasonMessage }}</p>
  <p v-if="answer" role="status" class="notice">{{ answer }}</p>
</template>
