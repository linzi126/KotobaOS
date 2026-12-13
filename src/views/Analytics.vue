<script setup lang="ts">
import { computed, onScopeDispose, ref, watchEffect } from 'vue'
import { liveQuery } from 'dexie'
import { init, use } from 'echarts/core'
import { BarChart } from 'echarts/charts'
import { GridComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import { db } from '../data/db'
import LearningHistory from '../components/LearningHistory.vue'

use([BarChart, GridComponent, TooltipComponent, CanvasRenderer])
const chart = ref<HTMLDivElement>()
const failed = ref(false)
const range = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric' })
const number = new Intl.NumberFormat('zh-CN')
const today = new Date()
const days = Array.from({ length: 14 }, (_, index) => {
  const date = new Date(today)
  date.setHours(0, 0, 0, 0)
  date.setDate(date.getDate() - (13 - index))
  return date
})
const dateKey = (value: Date) => value.toLocaleDateString('sv-SE')
const results = ref<{ days: { label: string; review: number; newItems: number }[]; correct: number; graded: number; usages: number; total: number; mistakes: number }>()
const period = computed(() => results.value?.days.reduce((sum, day) => ({
  newItems: sum.newItems + day.newItems,
  reviews: sum.reviews + day.review,
}), { newItems: 0, reviews: 0 }))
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
  const element = chart.value
  const points = results.value?.days
  if (!element || !points) return
  const instance = init(element)
  const systemTheme = window.matchMedia('(prefers-color-scheme: dark)')
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const draw = () => {
    const style = getComputedStyle(element)
    const palette = (token: string) => style.getPropertyValue(token).trim()
    const compact = element.clientWidth < 540
    instance.setOption({
      animation: !reducedMotion.matches,
      animationDuration: 350,
      tooltip: {
        trigger: 'axis',
        confine: true,
        backgroundColor: palette('--surface'),
        borderColor: palette('--line'),
        textStyle: { color: palette('--ink') },
        axisPointer: { type: 'shadow', shadowStyle: { color: palette('--selected'), opacity: .65 } },
      },
      grid: { top: 14, left: 4, right: 9, bottom: 10 },
      xAxis: {
        type: 'category',
        data: points.map(day => day.label.replace(/^0/, '').replace('-0', '/').replace('-', '/')),
        axisTick: { show: false },
        axisLine: { lineStyle: { color: palette('--line') } },
        axisLabel: { color: palette('--muted'), interval: compact ? 3 : 1, showMaxLabel: true, hideOverlap: true, margin: 12 },
      },
      yAxis: {
        type: 'value', min: 0, minInterval: 1, splitNumber: 4,
        axisLabel: { color: palette('--muted') },
        splitLine: { lineStyle: { color: palette('--line'), type: 'dashed' } },
      },
      series: [
        { name: '新增知识', type: 'bar', data: points.map(day => day.newItems), barMaxWidth: 19, itemStyle: { color: palette('--trend-new'), borderRadius: [4, 4, 0, 0] } },
        { name: '复习', type: 'bar', data: points.map(day => day.review), barMaxWidth: 19, itemStyle: { color: palette('--trend-review'), borderRadius: [4, 4, 0, 0] } },
      ],
    })
  }
  draw()
  const observer = new ResizeObserver(() => { instance.resize(); draw() })
  observer.observe(element)
  const themeObserver = new MutationObserver(draw)
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  systemTheme.addEventListener('change', draw)
  reducedMotion.addEventListener('change', draw)
  onCleanup(() => {
    observer.disconnect()
    themeObserver.disconnect()
    systemTheme.removeEventListener('change', draw)
    reducedMotion.removeEventListener('change', draw)
    instance.dispose()
  })
}, { flush: 'post' })
</script>

<template>
  <div class="page-heading"><h1>学习统计</h1></div>
  <p v-if="failed" role="alert">无法读取学习记录。</p>
  <p v-else-if="!results || !period">读取中…</p>
  <template v-else>
    <section class="panel trend-panel" aria-labelledby="trend-title">
      <header class="trend-header">
        <h2 id="trend-title">近 14 日新增与复习</h2>
        <p class="trend-range">{{ range.formatRange(days[0], days[13]) }}</p>
      </header>
      <dl class="trend-totals">
        <div class="metric-new"><dt>新增知识</dt><dd>{{ number.format(period.newItems) }}<span>条</span></dd></div>
        <div class="metric-review"><dt>复习</dt><dd>{{ number.format(period.reviews) }}<span>次</span></dd></div>
      </dl>
      <div v-if="period.newItems || period.reviews" ref="chart" class="analytics-chart" aria-hidden="true"></div>
      <div v-else class="trend-empty">
        <p>近 14 天还没有学习活动</p>
        <RouterLink to="/inbox">整理收件箱</RouterLink>
        <RouterLink to="/study">开始学习</RouterLink>
      </div>
      <details class="trend-details">
        <summary>按日查看数据</summary>
        <table>
          <thead><tr><th scope="col">日期</th><th scope="col">新增</th><th scope="col">复习</th></tr></thead>
          <tbody><tr v-for="day in results.days" :key="day.label"><th scope="row">{{ day.label }}</th><td>{{ day.newItems }}</td><td>{{ day.review }}</td></tr></tbody>
        </table>
      </details>
    </section>
    <section class="panel workflow analytics-overview">
      <h2>学习记录</h2>
      <dl>
        <div><dt>知识点</dt><dd>{{ number.format(results.total) }}</dd></div>
        <div><dt>累计错题</dt><dd>{{ number.format(results.mistakes) }}</dd></div>
        <div><dt>实际使用</dt><dd>{{ number.format(results.usages) }}</dd></div>
        <div><dt>近 14 日客观题正确率</dt><dd>{{ results.graded ? Math.round(results.correct * 100 / results.graded) + '%（' + results.correct + '/' + results.graded + '）' : '未评估' }}</dd></div>
      </dl>
    </section>
    <LearningHistory />
  </template>
</template>

<style scoped>
.trend-panel {
  --trend-new: #565de5;
  --trend-review: #008574;
  padding: clamp(1rem, 4vw, 2rem);
}
:global(:root[data-theme="dark"] .trend-panel) {
  --trend-new: #a8aaff;
  --trend-review: #45cfb5;
}
@media (prefers-color-scheme: dark) {
  :global(:root:not([data-theme="light"]) .trend-panel) {
    --trend-new: #a8aaff;
    --trend-review: #45cfb5;
  }
}
.trend-header { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: .35rem 1rem; }
.trend-header h2 { font-size: clamp(1.15rem, 3vw, 1.55rem); letter-spacing: -.025em; }
.trend-range {
  margin: 0; padding: .2rem .65rem; background: var(--bg); border: 1px solid var(--line);
  border-radius: 100vw; color: var(--muted); font-size: .8rem;
}
.trend-totals { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .65rem; margin: 1.2rem 0 .7rem; }
.trend-totals div { display: block; border-radius: .8rem; border: 1px solid var(--line); padding: .75rem clamp(.6rem, 3vw, 1.1rem); }
.trend-totals dt { display: flex; gap: .5rem; align-items: center; color: var(--muted); font-size: .85rem; }
.trend-totals dt::before { content: ''; flex: 0 0 .55rem; width: .55rem; height: .55rem; border-radius: 50%; background: var(--metric); }
.metric-new { --metric: var(--trend-new); background: color-mix(in srgb, var(--metric) 7%, var(--surface)); }
.metric-review { --metric: var(--trend-review); background: color-mix(in srgb, var(--metric) 7%, var(--surface)); }
.trend-totals dd { color: var(--ink); font-size: clamp(1.6rem, 4vw, 2.35rem); line-height: 1.25; overflow-wrap: anywhere; }
.trend-totals dd span { font-size: .78rem; font-weight: 600; margin-inline-start: .35rem; color: var(--muted); }
.analytics-chart { width: 100%; height: clamp(14rem, 37vw, 21rem); }
.trend-empty { padding: 2rem .65rem; text-align: center; color: var(--muted); }
.trend-empty a { display: inline-block; margin: .5rem .4rem 0; }
.trend-details { margin-top: .5rem; border-top: 1px solid var(--line); padding-top: .7rem; color: var(--muted); font-size: .9rem; }
.trend-details table { margin-top: .65rem; font-variant-numeric: tabular-nums; }
.trend-details td, .trend-details th:not(:first-child) { text-align: right; }
.analytics-overview dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 11rem), 1fr)); gap: .65rem; margin-bottom: 0; }
.analytics-overview dl div { display: block; background: var(--bg); border: 0; border-radius: .7rem; padding: .6rem .8rem; }
.analytics-overview dt { font-size: .85rem; color: var(--muted); }
.analytics-overview dd { font-size: 1.25rem; overflow-wrap: anywhere; }
</style>
