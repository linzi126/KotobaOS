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
const tab = computed(() => {
  if (!entries.value.length) return 'empty'
  if (!scene.value || route.query.tab === 'lines') return 'lines'
  return route.query.tab === 'story' ? 'story' : 'memory'
})
const tabs = computed(() => scene.value
  ? [['memory', '记忆片段'], ['lines', '逐词例句'], ['story', '文章管理']]
  : [['lines', '逐词例句']])
const targets = computed(() => route.query.gaps === '1'
  ? graph.value?.missing.filter(word => !route.query.word || word.id === route.query.word)
  : undefined)
const limit = ref(pageSize)
watch(id, () => { limit.value = pageSize })
const shown = computed(() => tab.value !== 'lines' ? [] : list.value.slice(0, limit.value))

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
  return { entry, state, passages: state.passages?.map(item => ({ ...item, parts: markWords(item.ja, entry, list.value) })) }
}))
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
      :to="{ path: '/read/' + option.id, query: { tab: tab === 'memory' || id === '-' ? undefined : tab } }" replace>{{ option.label }}</RouterLink>
  </nav>
  <div v-if="loaded && options.length" class="reading-tools">
    <div role="radiogroup" class="reading-tabs" aria-label="读物类型">
      <RouterLink v-for="[key, label] in tabs" :key="key" role="radio" :aria-checked="tab === key" :class="{ selected: tab === key }"
        :to="{ path: '/read/' + id, query: { tab: key } }" replace>{{ label }}</RouterLink>
    </div>
    <button type="button" class="ghost" :aria-pressed="showChinese" @click="showChinese = !showChinese">{{ showChinese ? '隐藏中文' : '显示中文' }}</button>
  </div>
  <template v-if="loaded && tab === 'empty'">
    <p class="notice">先把表达收录到场景，读物就会按你的词汇匹配。<RouterLink to="/add">去收录</RouterLink></p>
  </template>
  <MemoryReader v-else-if="tab === 'memory' && scene && graph && list.length" :key="scene.id"
    :scene="scene" :words="list" :graph="graph" :show-chinese="showChinese" />
  <SceneStory v-else-if="tab === 'story' && scene" :key="scene.id" :scene="scene" :entries="list" :missing="graph?.missing ?? []" :targets="targets" :show-chinese="showChinese" />
  <section v-else-if="items.length" class="card" aria-label="读物内容">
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
    <p v-if="list.length > limit" class="actions"><button type="button" class="ghost" @click="limit += pageSize">再显示 {{ Math.min(pageSize, list.length - limit) }} 条</button></p>
  </section>
  <p v-else-if="loaded" class="empty">{{ options.length ? '这个场景还没有表达。' : '还没有收录表达。' }}<RouterLink to="/add">去收录</RouterLink></p>
  <p v-if="items.length" class="hint">例句来自词条里保存的例句和备注、AI 补全的场景句、JLPT 词库、Tatoeba 和维基词典，应用不会自己编句子。词典例句多为通用句子或搭配，部分 Tatoeba 中文为机器翻译，仅供参考。</p>
</template>
