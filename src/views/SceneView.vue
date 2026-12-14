<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import EntryRow from '../components/EntryRow.vue'
import MasteryBar from '../components/MasteryBar.vue'
import { filterEntries } from '../data/entries'
import { emptyStats } from '../data/scenes'
import { mastery, masteryLabels, masteryOrder } from '../data/srs'
import { entries, loaded, sceneById, stats } from '../store'

const route = useRoute()
const id = String(route.params.id)
const scene = computed(() => sceneById.value.get(id))
const sceneStats = computed(() => stats.value.get(id) ?? emptyStats())
const list = computed(() => filterEntries(entries.value, { sceneId: id }, 'text'))
const sections = computed(() => [...masteryOrder].reverse().map(level => ({
  level, items: list.value.filter(entry => mastery(entry.card) === level),
})).filter(section => section.items.length))
</script>

<template>
  <template v-if="scene">
    <header class="page-head">
      <div>
        <p class="kicker"><RouterLink to="/">场景</RouterLink> · {{ scene.group }}</p>
        <h1><span aria-hidden="true">{{ scene.icon }}</span> {{ scene.name }}</h1>
        <p v-if="scene.note" class="muted">{{ scene.note }}</p>
      </div>
      <RouterLink class="button ghost" :to="'/scenes?edit=' + scene.id">编辑场景</RouterLink>
    </header>

    <section class="card">
      <p class="muted">{{ sceneStats.total }} 条表达<template v-if="sceneStats.due">，{{ sceneStats.due }} 条待复习</template></p>
      <MasteryBar :stats="sceneStats" />
      <div class="actions">
        <RouterLink v-if="sceneStats.total" class="button primary" :to="'/drill/' + scene.id">🎯 场景演练</RouterLink>
        <RouterLink v-if="sceneStats.due" class="button" :to="'/review?scene=' + scene.id">只复习这个场景</RouterLink>
        <RouterLink class="button ghost" :to="'/add?scene=' + scene.id">＋ 收录到这里</RouterLink>
      </div>
      <p v-if="sceneStats.total" class="hint">演练：看中文提示，说出或写出你在这个场景会用的日语，检查能不能真正调出来。</p>
    </section>

    <p v-if="loaded && !list.length" class="empty">这个场景还没有表达。下次在{{ scene.name }}遇到不会的日语，就收录到这里。</p>
    <section v-for="section in sections" :key="section.level" class="entry-section">
      <h2><i :class="'dot m-' + section.level"></i>{{ masteryLabels[section.level] }} <span class="muted">{{ section.items.length }}</span></h2>
      <ul class="entry-list">
        <EntryRow v-for="entry in section.items" :key="entry.id" :entry="entry" />
      </ul>
    </section>
  </template>
  <section v-else-if="loaded" class="card">
    <h1>找不到这个场景</h1>
    <RouterLink to="/">回到场景地图</RouterLink>
  </section>
</template>
