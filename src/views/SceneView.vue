<script setup lang="ts">
import WordPicture from '../components/WordPicture.vue'
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import SceneMark from '../components/SceneMark.vue'
import ToolLink from '../components/ToolLink.vue'
import MasteryBar from '../components/MasteryBar.vue'
import { filterEntries } from '../data/entries'
import { canDictate } from '../data/dictation'
import { emptyStats } from '../data/scenes'
import { mastery, masteryLabels, masteryOrder } from '../data/srs'
import { searchEntries, searchRank } from '../data/search'
import { preferences } from '../data/settings'
import { entries, loaded, sceneById, stats } from '../store'
import { sizeClass } from '../text-size'

const route = useRoute()
const id = String(route.params.id)
const scene = computed(() => sceneById.value.get(id))
const sceneStats = computed(() => stats.value.get(id) ?? emptyStats())
const list = computed(() => filterEntries(entries.value, { sceneId: id }, 'text'))
const canListen = computed(() => list.value.some(canDictate))
const filter = ref('')
const shown = computed(() => {
  if (!filter.value.trim()) return list.value
  return searchEntries(list.value, filter.value).filter(hit => hit.rank < searchRank.mention).map(hit => hit.entry)
})
// 还没学会的排在前面。
const sections = computed(() => [...masteryOrder].reverse().map(level => ({
  level, items: shown.value.filter(entry => mastery(entry.card) === level),
})).filter(section => section.items.length))
</script>

<template>
  <div v-if="scene">
    <header class="page-head scene-head">
      <SceneMark :icon="scene.icon" :name="scene.name" :group="scene.group" size="lg" />
      <div class="grow">
        <p class="kicker"><RouterLink to="/">场景</RouterLink> · {{ scene.group }}</p>
        <h1>{{ scene.name }}</h1>
        <p v-if="scene.note" class="muted">{{ scene.note }}</p>
      </div>
      <RouterLink class="button ghost" :to="'/scenes?edit=' + scene.id">编辑场景</RouterLink>
    </header>

    <section class="card">
      <p class="scene-summary">{{ sceneStats.total }} 条表达<b v-if="sceneStats.due">{{ sceneStats.due }} 条待复习</b></p>
      <MasteryBar :stats="sceneStats" />
      <div class="tools">
        <ToolLink v-if="sceneStats.total" :to="'/drill/' + scene.id" icon="chat" label="场景演练" tone="blue" />
        <ToolLink v-if="sceneStats.total" :to="'/read/' + scene.id" icon="book" label="场景读物" tone="green" />
        <ToolLink v-if="canListen" :to="'/dictation?scene=' + scene.id" icon="pen" label="单词听写" tone="coral" />
        <ToolLink :to="'/add?scene=' + scene.id" icon="plus" label="收录到这里" tone="amber" />
      </div>
      <RouterLink v-if="sceneStats.due" class="button primary block" :to="'/review?scene=' + scene.id">只复习这个场景</RouterLink>
    </section>

    <p v-if="loaded && !list.length" class="empty">这个场景还没有表达。下次在{{ scene.name }}遇到不会的日语，就收录到这里。</p>
    <template v-else>
      <input :value="filter" type="search" autocapitalize="off" autocorrect="off" @input="filter = ($event.target as HTMLInputElement).value" class="search scene-filter" placeholder="在这个场景里搜索…" aria-label="在这个场景里搜索">
    </template>
    <section v-for="section in sections" :key="section.level" class="wgroup" :class="'g-' + section.level">
      <h2><span class="dot" :class="'m-' + section.level"></span>{{ masteryLabels[section.level] }}<span class="count-pill">{{ section.items.length }}</span></h2>
      <div class="word-grid">
        <RouterLink v-for="entry in section.items" :key="entry.id" class="word-card" :to="'/entry/' + entry.id">
          <WordPicture :entry="entry" />
          <span v-if="preferences.showReading && entry.reading && entry.reading !== entry.text" class="r" lang="ja">{{ entry.reading }}</span>
          <span class="w" :class="sizeClass(entry.text)" lang="ja">{{ entry.text }}</span>
          <span class="m">{{ entry.meaning || '（还没有中文意思）' }}</span>
        </RouterLink>
      </div>
    </section>
    <p v-if="filter && !shown.length" class="empty">没有符合的表达。</p>
  </div>
  <section v-else-if="loaded" class="card">
    <h1>找不到这个场景</h1>
    <RouterLink to="/">回到场景地图</RouterLink>
  </section>
</template>
