<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import AppIcon from '../components/AppIcon.vue'
import EntryRow from '../components/EntryRow.vue'
import { filterEntries, type EntrySort } from '../data/entries'
import { groupScenes } from '../data/scenes'
import { entryKinds, kindLabels, type EntryKind } from '../data/schema'
import { masteryLabels, masteryOrder, type Mastery } from '../data/srs'
import { entries, loaded, scenes } from '../store'

const route = useRoute()
const query = ref(typeof route.query.q === 'string' ? route.query.q : '')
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
watch([query, sceneId, level, kind, starred, sort], () => { limit.value = 50 })
const filtered = computed(() => Boolean(query.value || sceneId.value || level.value || kind.value || starred.value))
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
        <option value="text">按读音</option>
      </select>
      <label class="check"><input v-model="starred" type="checkbox"> 只看收藏</label>
    </div>
  </section>

  <p class="muted small" role="status">{{ results.length }} 条<template v-if="filtered"> · <button type="button" class="link" @click="clear">清除筛选</button></template></p>
  <p v-if="loaded && !entries.length" class="empty">词库还是空的。<RouterLink to="/add">收录第一条表达</RouterLink>，或从 <RouterLink to="/jlpt">JLPT 词库</RouterLink> 挑单词。</p>
  <ul class="entry-list">
    <EntryRow v-for="entry in results.slice(0, limit)" :key="entry.id" :entry="entry" show-scenes />
  </ul>
  <div v-if="results.length > limit" class="actions"><button type="button" class="ghost" @click="limit += 100">显示更多（还有 {{ results.length - limit }} 条）</button></div>
</template>
