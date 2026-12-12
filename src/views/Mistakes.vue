<script setup lang="ts">
import { onScopeDispose, ref } from 'vue'
import { liveQuery } from 'dexie'
import { db } from '../data/db'
import { saveRetest, variantForMistake, type Variant } from '../data/retest'

type Entry = { id: string; category: string; expression: string; answer: string; expected: string; due?: string; createdAt: string; retests: number }
const rows = ref<Entry[]>()
const failed = ref(false)
const active = ref<{ id: string; variant?: Variant }>()
const response = ref('')
const answer = ref('')
const busy = ref(false)

async function open(id: string) {
  busy.value = true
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

const subscription = liveQuery(async () => {
  const mistakes = await db.table('mistakes').orderBy('createdAt').reverse().limit(50).toArray()
  return Promise.all(mistakes.map(async mistake => {
    const [item, attempt] = await Promise.all([db.knowledge.get(mistake.itemId), db.table('attempts').get(mistake.attemptId)])
    const exercise = attempt && await db.table('exercises').get(attempt.exerciseId)
    const card = exercise && await db.table('cards').where('[itemId+mode]').equals([mistake.itemId, exercise.mode]).first()
    return {
      id: mistake.id, category: mistake.category, expression: item?.expression || '', answer: attempt?.response || '',
      expected: exercise?.answers.join(' / ') || '', due: card?.due, createdAt: mistake.createdAt, retests: mistake.retestIds.length,
    }
  }))
}).subscribe({
  next: value => { rows.value = value },
  error: () => { failed.value = true },
})
onScopeDispose(() => subscription.unsubscribe())
</script>

<template>
  <div class="page-heading"><h1>错题记录</h1><RouterLink to="/study">返回学习中心</RouterLink></div>
  <p v-if="failed" role="alert">无法读取错题。</p>
  <p v-else-if="!rows">读取中…</p>
  <p v-else-if="!rows.length" class="panel">目前没有错题。</p>
  <template v-else>
    <p class="muted">显示最近 50 条。忘记的卡片按 FSRS 的重学时间回到队列。</p>
    <article v-for="row in rows" :key="row.id" class="panel inbox-row">
      <div class="metadata"><span>{{ row.category }}</span><time :datetime="row.createdAt">{{ new Date(row.createdAt).toLocaleString() }}</time></div>
      <template v-if="active?.id !== row.id || !active.variant || answer">
        <h2 lang="ja">{{ row.expression }}</h2>
        <p>你的作答：{{ row.answer || '未输入' }}</p>
        <p>参考：{{ row.expected }}</p>
      </template>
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
  <p v-if="answer" role="status" class="notice">{{ answer }}</p>
</template>
