<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import MasteryBar from '../components/MasteryBar.vue'
import { filterEntries } from '../data/entries'
import { emptyStats } from '../data/scenes'
import { mastery, masteryLabels, masteryOrder } from '../data/srs'
import { normalized } from '../data/search-keys'
import { preferences } from '../data/settings'
import { entries, loaded, sceneById, sceneHue, stats } from '../store'

const route = useRoute()
const id = String(route.params.id)
const scene = computed(() => sceneById.value.get(id))
const sceneStats = computed(() => stats.value.get(id) ?? emptyStats())
const list = computed(() => filterEntries(entries.value, { sceneId: id }, 'text'))
const filter = ref('')
const shown = computed(() => {
  const key = normalized(filter.value.trim())
  if (!key) return list.value
  return list.value.filter(entry => [entry.text, entry.reading, entry.meaning].some(value => normalized(value).includes(key)))
})
// 还没学会的排在前面。
const levelHints: Record<string, string> = { new: '还没开始学', learning: '正在记，常回来看看', familiar: '基本记住了', mastered: '已经掌握' }
const sections = computed(() => [...masteryOrder].reverse().map(level => ({
  level, items: shown.value.filter(entry => mastery(entry.card) === level),
})).filter(section => section.items.length))
</script>

<template>
  <div v-if="scene" :style="{ '--h': sceneHue(scene.id) }">
    <header class="page-head scene-head">
      <span class="scene-icon lg" aria-hidden="true">{{ scene.icon }}</span>
      <div class="grow">
        <p class="kicker"><RouterLink to="/">场景</RouterLink> · {{ scene.group }}</p>
        <h1>{{ scene.name }}</h1>
        <p v-if="scene.note" class="muted">{{ scene.note }}</p>
      </div>
      <RouterLink class="button ghost" :to="'/scenes?edit=' + scene.id">编辑场景</RouterLink>
    </header>

    <section class="card">
      <p class="muted">{{ sceneStats.total }} 条表达<template v-if="sceneStats.due">，{{ sceneStats.due }} 条待复习</template></p>
      <MasteryBar :stats="sceneStats" />
      <div class="actions">
        <RouterLink v-if="sceneStats.total" class="button primary" :to="'/drill/' + scene.id">🎯 场景演练</RouterLink>
        <RouterLink v-if="sceneStats.total" class="button" :to="'/read/' + scene.id">📖 场景读物</RouterLink>
        <RouterLink v-if="sceneStats.due" class="button" :to="'/review?scene=' + scene.id">只复习这个场景</RouterLink>
        <RouterLink class="button ghost" :to="'/add?scene=' + scene.id">＋ 收录到这里</RouterLink>
      </div>
      <p v-if="sceneStats.total" class="hint">演练：看中文提示，说出或写出你在这个场景会用的日语，检查能不能真正调出来。</p>
    </section>

    <p v-if="loaded && !list.length" class="empty">这个场景还没有表达。下次在{{ scene.name }}遇到不会的日语，就收录到这里。</p>
    <template v-else>
      <input v-model="filter" type="search" class="search scene-filter" placeholder="在这个场景里搜索…" aria-label="在这个场景里搜索">
    </template>
    <section v-for="section in sections" :key="section.level" class="wgroup" :class="'g-' + section.level">
      <h2><span class="dot" :class="'m-' + section.level"></span>{{ masteryLabels[section.level] }}<span class="count-pill">{{ section.items.length }}</span><span class="muted small">{{ levelHints[section.level] }}</span></h2>
      <div class="word-grid">
        <RouterLink v-for="entry in section.items" :key="entry.id" class="word-card" :to="'/entry/' + entry.id">
          <span v-if="preferences.showReading && entry.reading && entry.reading !== entry.text" class="r" lang="ja">{{ entry.reading }}</span>
          <span class="w" lang="ja">{{ entry.text }}</span>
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
