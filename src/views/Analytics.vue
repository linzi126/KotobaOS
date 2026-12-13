<script setup lang="ts">
import { computed, onScopeDispose, ref, watch, watchEffect } from 'vue'
import { liveQuery } from 'dexie'
import { init, use } from 'echarts/core'
import { BarChart, LineChart } from 'echarts/charts'
import { GridComponent, MarkLineComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import { db } from '../data/db'
import InterfaceIcon from '../components/InterfaceIcon.vue'
import LearningHistory from '../components/LearningHistory.vue'

use([BarChart, LineChart, GridComponent, MarkLineComponent, CanvasRenderer])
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
const activeIndex = ref(13)
const weekday = new Intl.DateTimeFormat('zh-CN', { weekday: 'short' })
const dateKey = (value: Date) => value.toLocaleDateString('sv-SE')
const results = ref<{ days: { label: string; review: number; newItems: number }[]; correct: number; graded: number; usages: number; total: number; mistakes: number }>()
const period = computed(() => results.value?.days.reduce((sum, day) => ({
  newItems: sum.newItems + day.newItems,
  reviews: sum.reviews + day.review,
}), { newItems: 0, reviews: 0 }))
const selectedDay = computed(() => results.value?.days[activeIndex.value])
const activeDays = computed(() => results.value?.days.filter(day => day.newItems || day.review).length ?? 0)
const selectedDate = computed(() => range.format(days[activeIndex.value]) + ' · ' + weekday.format(days[activeIndex.value]))
const numberFormat = (value: number) => number.format(value)
const axisDate = (label: string) => label.split('-').map(Number).join('/')

function scale(values: number[]) {
  const peak = Math.max(1, ...values)
  const raw = peak / 3
  const power = 10 ** Math.floor(Math.log10(raw))
  const interval = Math.max(1, power * ([1, 2, 5, 10].find(step => step >= raw / power) ?? 10))
  return { min: 0, max: Math.ceil(peak / interval) * interval, interval }
}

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
  next: value => {
    if (!results.value) {
      const last = value.days.findLastIndex(day => day.review || day.newItems)
      if (last >= 0) activeIndex.value = last
    }
    results.value = value
    failed.value = false
  },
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
  const labels = points.map(day => axisDate(day.label))
  const additions = points.map(day => day.newItems)
  const reviews = points.map(day => day.review)
  const additionScale = scale(additions)
  const reviewScale = scale(reviews)
  const marker = (index: number) => ({
    symbol: 'none', animation: false, silent: true, label: { show: false },
    lineStyle: { color: getComputedStyle(element).getPropertyValue('--muted').trim(), opacity: .5, type: 'dashed' as const },
    data: [{ xAxis: labels[index] }],
  })
  const draw = (index: number) => {
    const style = getComputedStyle(element)
    const palette = (token: string) => style.getPropertyValue(token).trim()
    const compact = element.clientWidth < 550
    const axis = {
      type: 'value' as const, axisLabel: { color: palette('--muted'), fontSize: 11, margin: 10 },
      splitLine: { lineStyle: { color: palette('--line'), type: 'dashed' as const } },
    }
    const category = {
      type: 'category' as const, data: labels, boundaryGap: true,
      axisTick: { show: false }, axisLine: { lineStyle: { color: palette('--line') } },
    }
    instance.setOption({
      animation: !reducedMotion.matches,
      animationDuration: 250,
      grid: [
        { top: 34, left: 47, right: 15, height: '32%' },
        { top: '57%', left: 47, right: 15, bottom: 27 },
      ],
      xAxis: [
        { ...category, gridIndex: 0, axisLabel: { show: false } },
        { ...category, gridIndex: 1, axisLabel: {
          color: palette('--muted'), fontSize: 11, interval: compact ? 3 : 1,
          showMaxLabel: true, hideOverlap: true, margin: 11,
        } },
      ],
      yAxis: [{ ...axis, ...additionScale, gridIndex: 0 }, { ...axis, ...reviewScale, gridIndex: 1 }],
      series: [
        { name: '新增知识', type: 'line', xAxisIndex: 0, yAxisIndex: 0, data: additions,
          symbol: 'circle', symbolSize: 5, showSymbol: true, lineStyle: { width: 2.5, color: palette('--trend-new') },
          itemStyle: { color: palette('--trend-new') }, areaStyle: { opacity: .12 }, markLine: marker(index) },
        { name: '复习', type: 'bar', xAxisIndex: 1, yAxisIndex: 1, data: reviews, barMaxWidth: 20,
          itemStyle: { color: palette('--trend-review'), borderRadius: [4, 4, 0, 0] }, markLine: marker(index) },
      ],
    })
  }
  const update = () => draw(activeIndex.value)
  queueMicrotask(() => { if (!instance.isDisposed()) update() })
  const observer = new ResizeObserver(() => { instance.resize(); update() })
  observer.observe(element)
  const themeObserver = new MutationObserver(update)
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  systemTheme.addEventListener('change', update)
  reducedMotion.addEventListener('change', update)
  const updateMarker = watch(activeIndex, index => {
    instance.setOption({ series: [{ markLine: marker(index) }, { markLine: marker(index) }] })
  })
  const renderer = instance.getZr()
  renderer.on('click', event => {
    const position = [event.offsetX, event.offsetY]
    const gridIndex = instance.containPixel({ gridIndex: 0 }, position) ? 0
      : instance.containPixel({ gridIndex: 1 }, position) ? 1 : -1
    if (gridIndex === -1) return
    const index = instance.convertFromPixel({ xAxisIndex: gridIndex }, position[0])
    if (typeof index === 'number' && index >= 0 && index < points.length) activeIndex.value = index
  })
  onCleanup(() => {
    updateMarker()
    observer.disconnect()
    themeObserver.disconnect()
    systemTheme.removeEventListener('change', update)
    reducedMotion.removeEventListener('change', update)
    renderer.off('click')
    instance.dispose()
  })
}, { flush: 'post' })
</script>

<template>
  <header class="page-heading dashboard-title analytics-title">
    <h1>学习统计</h1>
    <p class="analytics-range">{{ range.formatRange(days[0], days[13]) }}</p>
  </header>
  <p v-if="failed" role="alert">无法读取学习记录。</p>
  <p v-else-if="!results || !period">读取中…</p>
  <template v-else>
    <section class="panel trend-panel" aria-labelledby="trend-title">
      <header class="trend-header">
        <div><h2 id="trend-title">近 14 日新增与复习</h2><p class="muted">分别使用独立刻度</p></div>
        <p class="activity-days"><span aria-hidden="true"></span>活跃 {{ activeDays }} / 14 天</p>
      </header>
      <dl class="trend-totals">
        <div class="metric-new"><dt>新增知识</dt><dd>{{ numberFormat(period.newItems) }}<span>条</span></dd></div>
        <div class="metric-review"><dt>复习</dt><dd>{{ numberFormat(period.reviews) }}<span>次</span></dd></div>
      </dl>
      <div v-if="(period.newItems || period.reviews) && selectedDay" class="trend-content">
        <div class="chart-plot">
          <span class="chart-label label-new">每日新增 · 条</span>
          <span class="chart-label label-review">每日复习 · 次</span>
          <div ref="chart" class="analytics-chart" aria-hidden="true"></div>
        </div>
        <aside class="day-card" aria-label="单日数据">
          <div class="day-top">
            <div><p class="muted">单日数据</p><h3 aria-live="polite">{{ selectedDate }}</h3></div>
            <div class="day-controls">
              <button type="button" aria-label="前一天" :disabled="activeIndex === 0" @click="activeIndex--"><InterfaceIcon name="left" /></button>
              <button type="button" aria-label="后一天" :disabled="activeIndex === 13" @click="activeIndex++"><InterfaceIcon name="right" /></button>
            </div>
          </div>
          <dl aria-live="polite">
            <div class="metric-new"><dt>新增</dt><dd>{{ numberFormat(selectedDay.newItems) }}</dd></div>
            <div class="metric-review"><dt>复习</dt><dd>{{ numberFormat(selectedDay.review) }}</dd></div>
          </dl>
        </aside>
      </div>
      <div v-else class="trend-empty">
        <span aria-hidden="true" class="section-icon"><InterfaceIcon name="chart" /></span>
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
.analytics-title, .trend-header { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: .7rem 1rem; }
.analytics-title p { margin-top: .35rem; }
.analytics-title .analytics-range, .activity-days {
  display: inline-flex; align-items: center; gap: .45rem; padding: .3rem .7rem;
  border-radius: 100vw; border: 1px solid var(--line); background: var(--surface); color: var(--muted); font-size: .8rem;
}
.activity-days { background: var(--surface-alt); }
.activity-days span { width: .5rem; height: .5rem; border-radius: 50%; background: var(--trend-review); }
.trend-panel { padding: clamp(.9rem, 2.9vw, 1.65rem); }
.trend-header h2 { font-size: clamp(1.15rem, 3vw, 1.5rem); letter-spacing: -.02em; }
.trend-header p { font-size: .83rem; }
.trend-totals { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .65rem; margin: 1rem 0 .95rem; }
.trend-totals div { display: block; border-radius: .9rem; border: 1px solid var(--line); padding: .62rem clamp(.6rem, 2vw, 1rem); }
.trend-totals dt, .day-card dt { display: flex; gap: .45rem; align-items: center; color: var(--muted); font-size: .85rem; }
.trend-totals dt::before, .day-card dt::before { content: ''; flex: 0 0 .55rem; width: .55rem; height: .55rem; border-radius: 50%; background: var(--metric); }
.metric-new { --metric: var(--trend-new); }
.metric-review { --metric: var(--trend-review); }
.trend-totals .metric-new, .trend-totals .metric-review { background: color-mix(in srgb, var(--metric) 8%, var(--surface)); }
.trend-totals dd { color: var(--ink); font-size: clamp(1.65rem, 4vw, 2.45rem); font-weight: 780; line-height: 1.25; overflow-wrap: anywhere; }
.trend-totals dd span { font-size: .8rem; font-weight: 580; margin-inline-start: .32rem; color: var(--muted); }
.trend-content { display: grid; grid-template-columns: minmax(0, 1fr) minmax(10.5rem, .28fr); align-items: start; gap: .8rem; }
.chart-plot { position: relative; min-width: 0; border: 1px solid var(--line); border-radius: .9rem; background: var(--surface-alt); }
.analytics-chart { width: 100%; height: clamp(17.7rem, 28vw, 21rem); cursor: crosshair; }
.chart-label { position: absolute; z-index: 1; inset-inline-start: .8rem; color: var(--muted); font-size: .73rem; font-weight: 700; pointer-events: none; }
.label-new { top: .4rem; color: var(--trend-new); }
.label-review { top: calc(57% - 1.45rem); color: var(--trend-review); }
.day-card { padding: .8rem; border: 1px solid var(--line); border-radius: .9rem; background: var(--trend-wash); }
.day-top { display: flex; justify-content: space-between; flex-wrap: wrap; gap: .5rem; align-items: center; }
.day-top p { font-size: .72rem; }
.day-top h3 { font-size: .97rem; margin: .12rem 0 0; }
.day-controls { display: flex; gap: .25rem; }
.day-controls button {
  display: grid; place-items: center; width: 2.75rem; min-height: 2.75rem; padding: 0; margin: 0;
  background: var(--surface); color: var(--accent); border-color: var(--line);
}
.day-card dl { margin: .65rem 0 0; }
.day-card dl div { gap: .4rem; padding: .4rem 0; }
.day-card dl div:last-child { border: 0; }
.day-card dd { color: var(--metric); font-size: 1.12rem; }
.trend-empty { padding: 1.5rem .65rem; text-align: center; color: var(--muted); }
.trend-empty .section-icon { margin: 0 auto .6rem; }
.trend-empty a { display: inline-block; margin: .5rem .4rem 0; }
.trend-details { margin-top: .85rem; border-top: 1px solid var(--line); padding-top: .7rem; color: var(--muted); font-size: .88rem; }
.trend-details table { margin-top: .65rem; font-variant-numeric: tabular-nums; }
.trend-details td, .trend-details th:not(:first-child) { text-align: right; }
.analytics-overview dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 10rem), 1fr)); gap: .65rem; margin-bottom: 0; }
.analytics-overview dl div { display: block; background: var(--surface-alt); border: 0; border-radius: .7rem; padding: .6rem .8rem; }
.analytics-overview dt { font-size: .85rem; color: var(--muted); }
.analytics-overview dd { font-size: 1.25rem; overflow-wrap: anywhere; }
@media (max-width: 1030px) {
  .trend-content { grid-template-columns: minmax(0, 1fr); }
  .day-card { display: flex; gap: .8rem; justify-content: space-between; flex-wrap: wrap; }
  .day-top { flex: 1 1 12rem; }
  .day-card dl { display: flex; align-items: center; gap: .9rem; margin: 0; }
  .day-card dl div { border: 0; align-items: baseline; padding: 0; }
}
</style>
