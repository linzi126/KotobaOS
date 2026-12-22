<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import MasteryBar from '../components/MasteryBar.vue'
import { db } from '../data/db'
import { todayCounts } from '../data/review'
import { emptyStats, groupScenes } from '../data/scenes'
import { backupOverdue, preferences } from '../data/settings'
import { mastery, masteryLabels, masteryOrder } from '../data/srs'
import { entries, loaded, now, sceneHue, scenes, stats } from '../store'

const today = ref<{ due: number; fresh: number }>()
watch([entries, now], async () => { today.value = await todayCounts(preferences.dailyNew) }, { immediate: true })

// 场景筛选：默认只显示有收录的场景，可切到「全部」；选择记在本机。一条都没收录时显示全部。
type SceneFilter = 'used' | 'all'
const sceneFilter = ref<SceneFilter>((() => { try { return localStorage.getItem('kotoba-scene-filter') === 'all' ? 'all' : 'used' } catch { return 'used' } })())
watch(sceneFilter, value => { try { localStorage.setItem('kotoba-scene-filter', value) } catch { /* 只在本页有效 */ } })
const usedScenes = computed(() => scenes.value.filter(scene => (stats.value.get(scene.id)?.total ?? 0) > 0))
const showFilter = computed(() => usedScenes.value.length > 0)
const groups = computed(() => groupScenes(showFilter.value && sceneFilter.value === 'used' ? usedScenes.value : scenes.value))
const unsorted = computed(() => stats.value.get(''))
const masteredShare = computed(() => {
  const list = entries.value
  if (!list.length) return 0
  return Math.round(list.filter(entry => mastery(entry.card) === 'mastered').length / list.length * 100)
})

function masteredOf(id: string) {
  const item = stats.value.get(id)
  return item?.total ? Math.round(item.counts.mastered / item.total * 100) : 0
}

const date = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' }).format(new Date())
const migration = ref<{ entries: number; scenes: number }>()
const migrationHidden = ref((() => { try { return localStorage.getItem('kotoba-migration-seen') === '1' } catch { return false } })())
void db.settings.get('legacy-migration').then(row => { migration.value = row?.value as typeof migration.value })
function hideMigration() {
  migrationHidden.value = true
  try { localStorage.setItem('kotoba-migration-seen', '1') } catch { /* 忽略 */ }
}
</script>

<template>
  <header class="page-head">
    <div>
      <p class="kicker">{{ date }}</p>
      <h1>我的日语场景地图</h1>
      <p class="lead">在哪里遇到，就在哪里复习。</p>
    </div>
  </header>

  <section v-if="migration && !migrationHidden" class="card banner" role="status">
    <div>
      <h2>已迁移旧版词库</h2>
      <p class="muted">{{ migration.entries }} 条表达和学习进度已转入 {{ migration.scenes }} 个场景。没有中文意思的词，可以在「设置 → AI 聊天补全」里批量补。旧数据原样保留在本机。</p>
    </div>
    <button type="button" class="ghost" @click="hideMigration">知道了</button>
  </section>

  <section class="card today" aria-labelledby="today-title">
    <div class="today-main">
      <h2 id="today-title">今天</h2>
      <nav v-if="today" class="today-counts" aria-label="今天">
        <RouterLink class="count-link c-due" to="/review?only=due" :aria-label="`待复习 ${today.due} 条，开始复习`"><span class="n">{{ today.due }}</span><span class="l">待复习</span></RouterLink>
        <RouterLink class="count-link c-new" to="/review?only=new" :aria-label="`新表达 ${today.fresh} 条，开始学习`"><span class="n">{{ today.fresh }}</span><span class="l">新表达</span></RouterLink>
        <RouterLink class="count-link c-all" to="/library" :aria-label="`已收录 ${entries.length} 条，查看词库`"><span class="n">{{ entries.length }}</span><span class="l">已收录</span></RouterLink>
      </nav>
    </div>
    <div class="actions">
      <RouterLink v-if="today && (today.due || today.fresh)" class="button primary" to="/review">开始复习</RouterLink>
      <p v-else-if="loaded && entries.length" class="muted">今天的复习完成了 🎉 去场景里演练一下吧。</p>
      <RouterLink v-if="loaded && !entries.length" class="button primary" to="/add">收录第一条表达</RouterLink>
    </div>
  </section>

  <p v-if="loaded && entries.length && backupOverdue()" class="notice">
    已经两周没有备份了。<RouterLink to="/settings#backup">现在备份</RouterLink>
  </p>

  <div class="reading-strip">
    <RouterLink :to="entries.length ? '/read' : '/read?tab=featured'">📖 场景读物</RouterLink>
    <span>从会议纪要到生活随笔，逐段对照阅读</span>
    <RouterLink to="/read?tab=featured">精选短文 →</RouterLink>
  </div>

  <section aria-labelledby="map-title">
    <div class="section-head">
      <h2 id="map-title">场景</h2>
      <div class="legend" aria-hidden="true">
        <span v-for="level in masteryOrder" :key="level"><i :class="'dot m-' + level"></i>{{ masteryLabels[level] }}</span>
      </div>
    </div>
    <p v-if="entries.length" class="muted small">已掌握 {{ masteredShare }}%。点一个场景，查看这个场景下的全部表达，或开始演练。</p>

    <div v-if="showFilter" class="segmented scene-switch" role="radiogroup" aria-label="显示哪些场景">
      <button type="button" role="radio" :aria-checked="sceneFilter === 'used'" :class="{ on: sceneFilter === 'used' }" @click="sceneFilter = 'used'">有收录（{{ usedScenes.length }}）</button>
      <button type="button" role="radio" :aria-checked="sceneFilter === 'all'" :class="{ on: sceneFilter === 'all' }" @click="sceneFilter = 'all'">全部（{{ scenes.length }}）</button>
    </div>

    <div v-for="group in groups" :key="group.name" class="scene-group">
      <h3>{{ group.name }}</h3>
      <div class="scene-grid">
        <RouterLink v-for="scene in group.scenes" :key="scene.id" class="scene-tile" :style="{ '--h': sceneHue(scene.id) }" :to="'/scene/' + scene.id">
          <span class="tile-top">
            <span class="scene-icon" aria-hidden="true">{{ scene.icon }}</span>
            <span v-if="stats.get(scene.id)?.due" class="badge" :title="'待复习 ' + stats.get(scene.id)?.due">{{ stats.get(scene.id)?.due }}</span>
          </span>
          <span class="tile-name">{{ scene.name }}</span>
          <span class="tile-meta"><span>{{ stats.get(scene.id)?.total ?? 0 }} 条</span><span v-if="stats.get(scene.id)?.total" class="cta">{{ masteredOf(scene.id) }}% 已掌握</span></span>
          <MasteryBar :stats="stats.get(scene.id) ?? emptyStats()" />
        </RouterLink>
      </div>
    </div>

    <div v-if="unsorted" class="scene-group">
      <h3>其他</h3>
      <div class="scene-grid">
        <RouterLink class="scene-tile" to="/library?scene=-">
          <span class="tile-top"><span class="scene-icon" aria-hidden="true">🗂️</span></span>
          <span class="tile-name">未分场景</span>
          <span class="tile-meta"><span>{{ unsorted.total }} 条</span></span>
          <MasteryBar :stats="unsorted" />
        </RouterLink>
      </div>
    </div>
    <p class="actions"><RouterLink class="button ghost" to="/scenes">＋ 新建或整理场景</RouterLink></p>
  </section>
</template>
