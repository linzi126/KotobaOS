<script setup lang="ts">
import { ref, watchEffect } from 'vue'
import { liveQuery } from 'dexie'
import { db } from '../data/db'
import { estimatedRetention } from '../data/study'

const open = ref(false)
const result = ref<{
  periods: { label: string; added: number; reviewed: number; used: number }[]
  stages: number[]
  retention: Awaited<ReturnType<typeof estimatedRetention>>
}>()
const error = ref(false)

watchEffect(onCleanup => {
  if (!open.value) return
  const sub = liveQuery(async () => {
    const now = new Date()
    const week = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    week.setDate(week.getDate() - (week.getDay() + 6) % 7)
    const periods = await Promise.all([
      { label: '本周', start: week },
      { label: '本月', start: new Date(now.getFullYear(), now.getMonth(), 1) },
      { label: '今年', start: new Date(now.getFullYear(), 0, 1) },
    ].map(async ({ label, start }) => {
      const from = start.toISOString()
      const to = now.toISOString()
      const [added, reviewed, used] = await Promise.all([
        db.knowledge.where('createdAt').between(from, to, true, true).count(),
        db.table('reviews').where('createdAt').between(from, to, true, true).count(),
        db.table('usages').where('createdAt').between(from, to, true, true).count(),
      ])
      return { label, added, reviewed, used }
    }))
    const stages = await Promise.all(Array.from({ length: 6 }, (_, stage) => db.knowledge.where('stage').equals(stage).count()))
    return { periods, stages, retention: await estimatedRetention(db, now) }
  }).subscribe({ next: value => { result.value = value; error.value = false }, error: () => { error.value = true } })
  onCleanup(() => sub.unsubscribe())
})
</script>

<template>
  <details class="panel workflow" @toggle="open = ($event.currentTarget as HTMLDetailsElement).open">
    <summary>长期学习统计</summary>
    <p v-if="error" role="alert">无法读取长期统计。</p>
    <template v-else-if="result">
      <table class="history-table">
        <thead><tr><th scope="col">周期</th><th scope="col">新增</th><th scope="col">复习</th><th scope="col">实际使用</th></tr></thead>
        <tbody><tr v-for="row in result.periods" :key="row.label"><th scope="row">{{ row.label }}</th><td>{{ row.added }}</td><td>{{ row.reviewed }}</td><td>{{ row.used }}</td></tr></tbody>
      </table>
      <h3>能力阶段分布</h3>
      <dl class="scene-stats">
        <div v-for="(count, index) in result.stages" :key="index"><dt>L{{ index }}</dt><dd>{{ count }}</dd></div>
      </dl>
      <p v-if="result.retention.value !== null">FSRS 估计保持率 {{ Math.round(result.retention.value * 100) }}% · 已评估 {{ result.retention.count }} 张卡</p>
      <p v-else>FSRS 估计保持率：未评估</p>
    </template>
    <p v-else>读取中…</p>
  </details>
</template>

<style scoped>
.history-table { margin-top: .65rem; font-variant-numeric: tabular-nums; }
.history-table td, .history-table th:not(:first-child) { text-align: right; }
</style>
