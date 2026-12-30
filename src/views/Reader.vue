<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import MemoryReader from '../components/MemoryReader.vue'
import { readingGraph } from '../data/memories'
import SceneStory from '../components/SceneStory.vue'
import SpeakButton from '../components/SpeakButton.vue'
import { filterEntries } from '../data/entries'
import { markWords, passagesFor, type Passage } from '../data/reader'
import type { Entry } from '../data/schema'
import { entries, loaded, scenes, stats, stories } from '../store'

const pageSize = 20
const route = useRoute()
const options = computed(() => [
  ...scenes.value.filter(scene => stats.value.get(scene.id)?.total).map(scene => ({ id: scene.id, label: scene.name })),
  ...(stats.value.get('') ? [{ id: '-', label: '未分场景' }] : []),
])
const id = computed(() => String(route.params.id || options.value[0]?.id || ''))
const title = computed(() => id.value === '-' ? '未分场景' : scenes.value.find(scene => scene.id === id.value)?.name ?? '')
// 新收录的在最上面。
const list = computed(() => id.value ? filterEntries(entries.value, { sceneId: id.value }) : [])
const scene = computed(() => scenes.value.find(item => item.id === id.value))
const graph = computed(() => scene.value ? readingGraph(scene.value, list.value, stories.value) : undefined)
// 两个旧地址都进入同一阅读流。只有管理操作单独打开。
const managing = computed(() => Boolean(scene.value) && route.query.tab === 'story')
const focus = computed(() => list.value.find(entry => entry.id === route.query.word))
const again = computed(() => route.query.again === '1' && focus.value)
const previous = computed(() => again.value ? [...new Set(graph.value?.byWord.get(again.value.id)?.map(item => item.genre))] : [])
const targets = computed(() => again.value ? [again.value] : route.query.gaps === '1'
  ? graph.value?.missing.filter(word => !route.query.word || word.id === route.query.word)
  : undefined)
const limit = ref(pageSize)
watch([id, focus], () => { limit.value = pageSize })
// 默认只为缺片段的词加载例句。单独选词时可同时查阅它的其他用法。
const supplement = computed(() => managing.value ? [] : focus.value ? [focus.value] : graph.value?.missing ?? list.value)
const shown = computed(() => supplement.value.slice(0, limit.value))

const showChinese = ref((() => { try { return localStorage.getItem('kotoba-reader-zh') !== '0' } catch { return true } })())
watch(showChinese, value => { try { localStorage.setItem('kotoba-reader-zh', value ? '1' : '0') } catch { /* 只在本页有效 */ } })

// 以「ID + 更新时间」为键：词条改过就重新取。
type State = { passages?: Passage[]; failed?: boolean }
const results = reactive(new Map<string, State>())
const keyOf = (entry: Entry) => entry.id + '|' + entry.updatedAt
async function load(entry: Entry) {
  const key = keyOf(entry)
  results.set(key, {})
  try { results.set(key, { passages: await passagesFor(entry) }) }
  catch { results.set(key, { failed: true }) }
}
watch(shown, rows => { for (const entry of rows) if (!results.has(keyOf(entry))) void load(entry) }, { immediate: true })
const items = computed(() => shown.value.map(entry => {
  const state = results.get(keyOf(entry)) ?? {}
  const existing = new Set(graph.value?.byWord.get(entry.id)?.flatMap(item => item.lines.map(line => line.ja)))
  return { entry, state, passages: state.passages?.filter(item => !existing.has(item.ja)).map(item => ({ ...item, parts: markWords(item.ja, entry, list.value) })) }
}).filter(item => !graph.value?.byWord.has(item.entry.id) || item.passages?.length))
</script>

<template>
  <header class="page-head">
    <div>
      <p class="kicker"><RouterLink to="/">场景</RouterLink></p>
      <h1>场景读物<template v-if="title"> · {{ title }}</template></h1>
    </div>
  </header>

  <nav v-if="options.length" class="chips" aria-label="选择场景">
    <RouterLink v-for="option in options" :key="option.id" class="chip" :class="{ on: option.id === id }"
      :to="'/read/' + option.id" replace>{{ option.label }}</RouterLink>
  </nav>
  <div v-if="loaded && options.length" class="reading-tools">
    <RouterLink v-if="managing" :to="'/read/' + id">← 返回读物</RouterLink>
    <RouterLink v-else-if="scene" :to="{ path: '/read/' + id, query: { tab: 'story' } }">文章管理</RouterLink>
    <button type="button" class="ghost" :aria-pressed="showChinese" @click="showChinese = !showChinese">{{ showChinese ? '隐藏中文' : '显示中文' }}</button>
  </div>
  <template v-if="loaded && !entries.length">
    <p class="notice">先把表达收录到场景，读物就会按你的词汇匹配。<RouterLink to="/add">去收录</RouterLink></p>
  </template>
  <MemoryReader v-else-if="!managing && scene && graph && list.length" :key="scene.id"
    :scene="scene" :words="list" :graph="graph" :show-chinese="showChinese" />
  <SceneStory v-else-if="managing && scene" :key="scene.id" :scene="scene" :entries="list" :missing="graph?.missing ?? []" :targets="targets" :previous="previous" :show-chinese="showChinese" />
  <p v-else-if="loaded && !list.length" class="empty">这个场景还没有表达。<RouterLink to="/add">去收录</RouterLink></p>
  <section v-if="items.length" class="card" aria-label="补充例句">
    <h2>{{ focus && graph?.byWord.has(focus.id) ? '其他用法' : '补充例句' }}</h2>
    <p v-if="id === '-'" class="hint">打开词条，点击「编辑」选择场景后，就能把这条表达关联到场景读物。</p>
    <article v-for="{ entry, state, passages } in items" :key="entry.id" class="reader-item" :aria-label="entry.text">
      <p class="reader-word"><RouterLink :to="'/entry/' + entry.id" lang="ja">{{ entry.text }}</RouterLink><span v-if="entry.reading && entry.reading !== entry.text" lang="ja">（{{ entry.reading }}）</span><template v-if="showChinese && entry.meaning"> {{ entry.meaning }}</template></p>
      <div v-for="item in passages" :key="item.ja">
        <p class="reader-ja" lang="ja"><template v-for="(part, index) in item.parts" :key="index"><RouterLink v-if="part.entryId" :to="'/entry/' + part.entryId">{{ part.text }}</RouterLink><template v-else>{{ part.text }}</template></template> <SpeakButton :text="item.ja" /></p>
        <p v-if="showChinese && item.zh" class="reader-zh">{{ item.zh }}</p>
        <p class="reader-source">来源：{{ item.source }}</p>
      </div>
      <p v-if="passages && !passages.length" class="hint">暂无例句。<RouterLink :to="'/entry/' + entry.id">补一句你遇到的原句</RouterLink></p>
      <p v-else-if="state.failed" class="hint" role="alert">词典暂时打不开。<button type="button" class="link" @click="load(entry)">重试</button></p>
      <p v-else-if="!passages" class="hint">正在找例句…</p>
    </article>
    <p v-if="supplement.length > limit" class="actions"><button type="button" class="ghost" @click="limit += pageSize">再显示 {{ Math.min(pageSize, supplement.length - limit) }} 条</button></p>
  </section>
  <p v-if="items.length" class="hint">通用例句仅供参考，不计入场景覆盖。部分 Tatoeba 译文由机器翻译。</p>
</template>
