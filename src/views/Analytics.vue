<script setup lang="ts">
import { onScopeDispose, ref, watchEffect } from 'vue'
import { liveQuery } from 'dexie'
import { init, use } from 'echarts/core'
import { LineChart } from 'echarts/charts'
import { GridComponent, TooltipComponent, LegendComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import { db } from '../data/db'

use([LineChart, GridComponent, TooltipComponent, LegendComponent, CanvasRenderer])
const chart = ref<HTMLDivElement>()
const failed = ref(false)
const days = Array.from({ length: 14 }, (_, index) => {
  const date = new Date()
  date.setHours(0, 0, 0, 0)
  date.setDate(date.getDate() - (13 - index))
  return date
})
const dateKey = (value: Date) => value.toLocaleDateString('sv-SE')
const results = ref<{ days: { label: string; review: number; newItems: number }[]; correct: number; graded: number; usages: number; total: number; mistakes: number }>()
const subscription = liveQuery(async () => {
  const start = days[0].toISOString()
  const [reviews, items, attempts, usages, total, mistakes] = await Promise.all([
    db.table('reviews').where('createdAt').aboveOrEqual(start).toArray(),
    db.knowledge.where('createdAt').aboveOrEqual(start).toArray(),
    db.table('attempts').where('createdAt').aboveOrEqual(start).toArray(),
    db.table('usages').count(),
    db.knowledge.count(),
    db.table('mistakes').count(),
  ])
  const points = new Map(days.map(date => [dateKey(date), { label: dateKey(date).slice(5), review: 0, newItems: 0 }]))
  for (const value of reviews) {
    const point = points.get(dateKey(new Date(value.createdAt)))
    if (point) point.review++
  }
  for (const value of items) {
    const point = points.get(dateKey(new Date(value.createdAt)))
    if (point) point.newItems++
  }
  return { days: [...points.values()], correct: attempts.filter(row => row.correct === true).length,
    graded: attempts.filter(row => typeof row.correct === 'boolean').length, total, usages, mistakes }
}).subscribe({
  next: value => { results.value = value },
  error: () => { failed.value = true },
})
onScopeDispose(() => subscription.unsubscribe())

watchEffect(onCleanup => {
  if (!chart.value || !results.value) return
  const instance = init(chart.value)
  instance.setOption({
    legend: { textStyle: { color: getComputedStyle(chart.value).color } },
    tooltip: { trigger: 'axis', renderMode: 'richText' },
    grid: { left: 35, right: 15, bottom: 34 },
    xAxis: { type: 'category', data: results.value.days.map(day => day.label), axisLabel: { color: getComputedStyle(chart.value).color } },
    yAxis: { type: 'value', minInterval: 1, axisLabel: { color: getComputedStyle(chart.value).color } },
    series: [
      { name: '新增知识', type: 'line', data: results.value.days.map(day => day.newItems), color: '#70a890' },
      { name: '复习', type: 'line', data: results.value.days.map(day => day.review), color: '#bd794e' },
    ],
  })
  const observer = new ResizeObserver(() => instance.resize())
  observer.observe(chart.value)
  onCleanup(() => { observer.disconnect(); instance.dispose() })
}, { flush: 'post' })
</script>

<template>
  <div class="page-heading"><h1>学习统计</h1></div>
  <p v-if="failed" role="alert">无法读取学习记录。</p>
  <p v-else-if="!results">读取中…</p>
  <template v-else>
    <section class="panel">
      <h2>学习记录</h2>
      <dl>
        <div><dt>知识点</dt><dd>{{ results.total }}</dd></div>
        <div><dt>累计错题</dt><dd>{{ results.mistakes }}</dd></div>
        <div><dt>实际使用</dt><dd>{{ results.usages }}</dd></div>
        <div><dt>近 14 日客观题正确率</dt><dd>{{ results.graded ? Math.round(results.correct * 100 / results.graded) + '%（' + results.correct + '/' + results.graded + '）' : '未评估' }}</dd></div>
      </dl>
    </section>
    <section class="panel workflow">
      <h2>近 14 日新增与复习</h2>
      <div ref="chart" class="analytics-chart" aria-hidden="true"></div>
      <details>
        <summary>按日查看数据</summary>
        <table><thead><tr><th scope="col">日期</th><th scope="col">新增</th><th scope="col">复习</th></tr></thead>
          <tbody><tr v-for="day in results.days" :key="day.label"><th scope="row">{{ day.label }}</th><td>{{ day.newItems }}</td><td>{{ day.review }}</td></tr></tbody>
        </table>
      </details>
    </section>
  </template>
</template>
