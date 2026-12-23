<script lang="ts">
import type { EntrySort } from '../data/entries'
// 看完单词返回时，仍是离开前的顺序。
let lastSort: EntrySort = 'recent'
</script>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import AppIcon from '../components/AppIcon.vue'
import EntryRow from '../components/EntryRow.vue'
import KanaIndex from '../components/KanaIndex.vue'
import LazyRows from '../components/LazyRows.vue'
import { filterEntries } from '../data/entries'
import { kanaOf, kanaRows, kanaSections } from '../data/kana-index'
import { groupScenes } from '../data/scenes'
import { entryKinds, kindLabels, type Entry, type EntryKind } from '../data/schema'
import { masteryLabels, masteryOrder, type Mastery } from '../data/srs'
import { entries, loaded, scenes } from '../store'

const route = useRoute()
const query = ref(typeof route.query.q === 'string' ? route.query.q : '')
const sceneId = ref(typeof route.query.scene === 'string' ? route.query.scene : '')
const level = ref<Mastery | ''>('')
const kind = ref<EntryKind | ''>('')
const starred = ref(false)
const sort = ref<EntrySort>(lastSort)
const limit = ref(50)
const filterCount = computed(() => [sceneId.value, level.value, kind.value, starred.value].filter(Boolean).length)
const showFilters = ref(Boolean(sceneId.value))

const groups = computed(() => groupScenes(scenes.value))
const results = computed(() => filterEntries(entries.value, {
  query: query.value, sceneId: sceneId.value, mastery: level.value, kind: kind.value, starred: starred.value,
}, sort.value))
watch([query, sceneId, level, kind, starred, sort], () => { limit.value = 50 })
const filtered = computed(() => Boolean(query.value || sceneId.value || level.value || kind.value || starred.value))

// —— 五十音定位：碰一下右侧的索引，列表就按五十音分段并跳过去 ——
const sections = computed(() => sort.value === 'text' ? kanaSections(results.value) : [])
const available = computed(() => sort.value === 'text' ? sections.value.map(section => section.kana) : [...new Set(results.value.map(kanaOf))])
const ordered = computed(() => kanaRows.flatMap(row => [...row.kana]).filter(kana => available.value.includes(kana)))
const blocks = (items: Entry[]) => Array.from({ length: Math.ceil(items.length / 10) }, (_, index) => items.slice(index * 10, index * 10 + 10))
const book = ref<HTMLElement>()
const current = ref<string>()
let before: EntrySort = 'recent'
watch(sort, (value, old) => { lastSort = value; if (value === 'text') before = old })
const heading = (kana: string) => book.value?.querySelector<HTMLElement>(`[data-kana="${kana}"]`)
async function jump(kana: string) {
  if (sort.value !== 'text') { sort.value = 'text'; await nextTick() }
  current.value = kana
  heading(kana)?.scrollIntoView({ block: 'start', behavior: 'instant' })
}
function leaveBook() {
  sort.value = before
  window.scrollTo({ top: 0, behavior: 'instant' })
}
let frame = 0
function follow() {
  if (sort.value !== 'text' || frame) return
  frame = requestAnimationFrame(() => {
    frame = 0
    const top = [...book.value?.querySelectorAll<HTMLElement>('[data-kana]') ?? []].filter(item => item.getBoundingClientRect().top <= 60).at(-1)
    current.value = top?.dataset.kana
  })
}
onMounted(() => window.addEventListener('scroll', follow, { passive: true }))
onUnmounted(() => { window.removeEventListener('scroll', follow); cancelAnimationFrame(frame) })
function clear() { query.value = ''; sceneId.value = ''; level.value = ''; kind.value = ''; starred.value = false }
</script>

<template>
  <header class="page-head">
    <h1>词库</h1>
    <div class="actions">
      <RouterLink class="button ghost" to="/jlpt">JLPT 词库</RouterLink>
    </div>
  </header>

  <section class="filters" aria-label="检索与筛选">
    <div class="search-row">
      <input v-model="query" type="search" class="search" placeholder="搜索日语、读音、中文…" aria-label="搜索">
      <button type="button" class="ghost" :aria-expanded="showFilters" @click="showFilters = !showFilters"><AppIcon name="sliders" />筛选<span v-if="filterCount" class="badge">{{ filterCount }}</span></button>
    </div>
    <div v-if="showFilters" class="filter-row">
      <select v-model="sceneId" aria-label="场景">
        <option value="">全部场景</option>
        <optgroup v-for="group in groups" :key="group.name" :label="group.name">
          <option v-for="scene in group.scenes" :key="scene.id" :value="scene.id">{{ scene.name }}</option>
        </optgroup>
        <option value="-">未分场景</option>
      </select>
      <select v-model="level" aria-label="掌握程度">
        <option value="">全部程度</option>
        <option v-for="item in masteryOrder" :key="item" :value="item">{{ masteryLabels[item] }}</option>
      </select>
      <select v-model="kind" aria-label="类型">
        <option value="">全部类型</option>
        <option v-for="item in entryKinds" :key="item" :value="item">{{ kindLabels[item] }}</option>
      </select>
      <select v-model="sort" aria-label="排序">
        <option value="recent">最近收录</option>
        <option value="due">下次复习</option>
        <option value="text">五十音</option>
      </select>
      <label class="check"><input v-model="starred" type="checkbox"> 只看收藏</label>
    </div>
  </section>

  <p class="muted small" role="status">{{ results.length }} 条<template v-if="sort === 'text'"> · 按五十音 · <button type="button" class="link" @click="leaveBook">{{ before === 'due' ? '回到下次复习' : '回到最近收录' }}</button></template><template v-if="filtered"> · <button type="button" class="link" @click="clear">清除筛选</button></template></p>
  <p v-if="loaded && !entries.length" class="empty">词库还是空的。<RouterLink to="/add">收录第一条表达</RouterLink>，或从 <RouterLink to="/jlpt">JLPT 词库</RouterLink> 挑单词。</p>
  <div v-if="sort === 'text'" ref="book" class="kana-book">
    <section v-for="section in sections" :key="section.kana" :data-kana="section.kana">
      <h2 :lang="section.kana === '#' ? undefined : 'ja'">{{ section.kana === '#' ? '其他（没有读音、字母和数字）' : section.kana }}</h2>
      <div class="kana-rows"><LazyRows v-for="part in blocks(section.items)" :key="part[0]!.id + part.length" :entries="part" :eager="results.length <= 100" /></div>
    </section>
  </div>
  <ul v-else class="entry-list" :class="{ 'beside-index': ordered.length > 1 }">
    <EntryRow v-for="entry in results.slice(0, limit)" :key="entry.id" :entry="entry" show-scenes />
  </ul>
  <KanaIndex v-if="ordered.length > 1" :available="ordered" :current="sort === 'text' ? current : undefined" @jump="jump" />
  <div v-if="sort !== 'text' && results.length > limit" class="actions"><button type="button" class="ghost" @click="limit += 100">显示更多（还有 {{ results.length - limit }} 条）</button></div>
</template>
