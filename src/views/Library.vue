<script setup lang="ts">
import SectionMark from '../components/SectionMark.vue'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppIcon from '../components/AppIcon.vue'
import EntryRow from '../components/EntryRow.vue'
import SearchBox from '../components/SearchBox.vue'
import SearchHits from '../components/SearchHits.vue'
import { filterEntries, type EntrySort } from '../data/entries'
import { listenOptions, setListenList } from '../data/listen'
import { groupScenes } from '../data/scenes'
import { entryKinds, kindLabels, type EntryKind } from '../data/schema'
import { searchEntries } from '../data/search'
import { masteryLabels, masteryOrder, type Mastery } from '../data/srs'
import { useSearchQuery } from '../search-query'
import { entries, loaded, scenes } from '../store'

const route = useRoute()
const query = useSearchQuery()
const sceneId = ref(typeof route.query.scene === 'string' ? route.query.scene : '')
const level = ref<Mastery | ''>('')
const kind = ref<EntryKind | ''>('')
const starred = ref(false)
const sort = ref<EntrySort>('recent')
const limit = ref(50)
const filterCount = computed(() => [sceneId.value, level.value, kind.value, starred.value].filter(Boolean).length)
const showFilters = ref(Boolean(sceneId.value))

const groups = computed(() => groupScenes(scenes.value))
const results = computed(() => filterEntries(entries.value, {
  query: query.value, sceneId: sceneId.value, mastery: level.value, kind: kind.value, starred: starred.value,
}, sort.value))
// 搜索时最匹配的在前；选了其他排序就按选的排。
const searching = computed(() => Boolean(query.value.trim()) && sort.value === 'recent')
const hits = computed(() => searching.value ? searchEntries(results.value, query.value) : [])
watch([query, sceneId, level, kind, starred, sort], () => { limit.value = 50 })
// 把现在看到的列表按同样的顺序连续朗读，没有展开的也算。
const router = useRouter()
function listen() {
  setListenList((searching.value ? hits.value.map(hit => hit.entry) : results.value).map(entry => entry.id),
    JSON.stringify([query.value.trim(), sceneId.value, level.value, kind.value, starred.value, sort.value]))
  void router.push('/listen')
}
const filtered = computed(() => Boolean(query.value || sceneId.value || level.value || kind.value || starred.value))
function clear() { query.value = ''; sceneId.value = ''; level.value = ''; kind.value = ''; starred.value = false }
</script>

<template>
  <header class="page-head">
    <SectionMark icon="library" /><h1>词库</h1>
    <div class="actions">
      <RouterLink class="button ghost" to="/jlpt">JLPT 词库</RouterLink>
    </div>
  </header>

  <section class="filters" aria-label="检索与筛选">
    <SearchBox v-model="query">
      <button type="button" class="ghost" :aria-expanded="showFilters" @click="showFilters = !showFilters"><AppIcon name="sliders" />筛选<span v-if="filterCount" class="badge">{{ filterCount }}</span></button>
    </SearchBox>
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
        <option value="text">按读音</option>
      </select>
      <label class="check"><input v-model="starred" type="checkbox"> 只看收藏</label>
    </div>
  </section>

  <div class="list-tools">
  <p class="muted small" role="status">{{ results.length }} 条<template v-if="filtered"> · <button type="button" class="link" @click="clear">清除筛选</button></template></p>
    <template v-if="results.length">
      <button type="button" class="ghost small" :aria-pressed="listenOptions.hideMeaning" @click="listenOptions.hideMeaning = !listenOptions.hideMeaning"><AppIcon :name="listenOptions.hideMeaning ? 'eye' : 'eyeOff'" />{{ listenOptions.hideMeaning ? '显示中文' : '隐藏中文' }}</button>
      <button type="button" class="ghost small" @click="listen"><AppIcon name="play" />连续朗读</button>
    </template>
  </div>
  <p v-if="loaded && !entries.length" class="empty">词库还是空的。<RouterLink to="/add">收录第一条表达</RouterLink>，或从 <RouterLink to="/jlpt">JLPT 词库</RouterLink> 挑单词。</p>
  <SearchHits v-if="searching && entries.length" :hits="hits.slice(0, limit)" :query="query" :hide-meaning="listenOptions.hideMeaning" />
  <ul v-else class="entry-list">
    <EntryRow v-for="entry in results.slice(0, limit)" :key="entry.id" :entry="entry" show-scenes :hide-meaning="listenOptions.hideMeaning" />
  </ul>
  <div v-if="results.length > limit" class="actions"><button type="button" class="ghost" @click="limit += 100">显示更多（还有 {{ results.length - limit }} 条）</button></div>
</template>
