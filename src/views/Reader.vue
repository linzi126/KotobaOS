<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import FeaturedReading from '../components/FeaturedReading.vue'
import SceneStory from '../components/SceneStory.vue'
import SpeakButton from '../components/SpeakButton.vue'
import { filterEntries } from '../data/entries'
import { markWords, passagesFor, type Passage } from '../data/reader'
import type { Entry } from '../data/schema'
import { entries, loaded, scenes, stats } from '../store'

const pageSize = 20
const route = useRoute()
const options = computed(() => [
  ...scenes.value.filter(scene => stats.value.get(scene.id)?.total).map(scene => ({ id: scene.id, label: scene.icon + ' ' + scene.name })),
  ...(stats.value.get('') ? [{ id: '-', label: '🗂️ 未分场景' }] : []),
])
const id = computed(() => String(route.params.id || options.value[0]?.id || ''))
const title = computed(() => id.value === '-' ? '未分场景' : scenes.value.find(scene => scene.id === id.value)?.name ?? '')
// 新收录的在最上面。
const list = computed(() => id.value ? filterEntries(entries.value, { sceneId: id.value }) : [])
const tab = computed(() => !options.value.length || route.query.tab === 'featured' ? 'featured'
  : route.query.tab === 'story' && scene.value ? 'story' : 'lines')
const scene = computed(() => scenes.value.find(item => item.id === id.value))
const showStory = computed(() => tab.value === 'story' && Boolean(scene.value))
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
      <h1>场景读物<template v-if="title && tab !== 'featured'"> · {{ title }}</template></h1>
      <p class="lead">读日常和职场短文，或用收录的表达练习阅读。</p>
    </div>
  </header>

  <div class="reading-tools">
    <div role="radiogroup" class="reading-tabs" aria-label="读物类型">
      <RouterLink v-for="[key, label] in [['featured','精选短文'], ['lines','逐词例句'], ['story','连贯文章']]"
        v-show="key === 'featured' || (key === 'lines' ? options.length : scene)"
        :key="key" role="radio" :aria-checked="tab === key" :class="{ selected: tab === key }"
        :to="{ path: route.path, query: { tab: key } }" replace>{{ label }}</RouterLink>
    </div>
    <button type="button" class="ghost" :aria-pressed="showChinese" @click="showChinese = !showChinese">{{ showChinese ? '隐藏中文' : '显示中文' }}</button>
  </div>
  <nav v-if="tab !== 'featured'" class="chips" aria-label="选择场景">
    <RouterLink v-for="option in options" :key="option.id" class="chip" :class="{ on: option.id === id }" :to="{ path: '/read/' + option.id, query: { tab } }" replace>{{ option.label }}</RouterLink>
  </nav>
  <FeaturedReading v-if="tab === 'featured'" :show-chinese="showChinese" />
  <SceneStory v-else-if="showStory && scene" :key="scene.id" :scene="scene" :entries="list" :show-chinese="showChinese" />
  <section v-else-if="items.length" class="card" aria-label="读物内容">
    <article v-for="{ entry, state, passages } in items" :key="entry.id" class="reader-item" :aria-label="entry.text">
      <p class="reader-word"><RouterLink :to="'/entry/' + entry.id" lang="ja">{{ entry.text }}</RouterLink><span v-if="entry.reading && entry.reading !== entry.text" lang="ja">（{{ entry.reading }}）</span><template v-if="showChinese && entry.meaning"> {{ entry.meaning }}</template></p>
      <div v-for="item in passages" :key="item.ja">
        <p class="reader-ja" lang="ja"><template v-for="(part, index) in item.parts" :key="index"><RouterLink v-if="part.entryId" :to="'/entry/' + part.entryId">{{ part.text }}</RouterLink><template v-else>{{ part.text }}</template></template> <SpeakButton :text="item.ja" /></p>
        <p v-if="showChinese && item.zh" class="reader-zh">{{ item.zh }}</p>
        <p class="hint">来源：{{ item.source }}</p>
      </div>
      <p v-if="passages && !passages.length" class="hint">暂无例句。<RouterLink :to="'/entry/' + entry.id">补一句你遇到的原句</RouterLink></p>
      <p v-else-if="state.failed" class="hint" role="alert">词典暂时打不开。<button type="button" class="link" @click="load(entry)">重试</button></p>
      <p v-else-if="!passages" class="hint">正在找例句…</p>
    </article>
    <p v-if="list.length > limit" class="actions"><button type="button" class="ghost" @click="limit += pageSize">再显示 {{ Math.min(pageSize, list.length - limit) }} 条</button></p>
  </section>
  <p v-else-if="loaded" class="empty">{{ options.length ? '这个场景还没有表达。' : '还没有收录表达。' }}<RouterLink to="/add">去收录</RouterLink></p>
  <p v-if="items.length && !showStory" class="hint">例句来自词条里保存的例句和备注、AI 补全的场景句、JLPT 词库、Tatoeba 和维基词典，应用不会自己编句子。词典例句多为通用句子或搭配，部分 Tatoeba 中文为机器翻译，仅供参考。</p>
</template>
