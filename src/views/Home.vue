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

const groups = computed(() => groupScenes(scenes.value))
const unsorted = computed(() => stats.value.get(''))
const masteredShare = computed(() => {
  const list = entries.value
  if (!list.length) return 0
  return Math.round(list.filter(entry => mastery(entry.card) === 'mastered').length / list.length * 100)
})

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
      <div class="spectrum" aria-hidden="true"><span v-for="scene in scenes" :key="scene.id" :style="{ background: `hsl(${sceneHue(scene.id)} 70% 55%)` }"></span></div>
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
        <RouterLink class="count-link" to="/review?only=due" :aria-label="`待复习 ${today.due} 条，开始复习`"><span class="n">{{ today.due }}</span><span class="l">待复习</span></RouterLink>
        <RouterLink class="count-link" to="/review?only=new" :aria-label="`新表达 ${today.fresh} 条，开始学习`"><span class="n">{{ today.fresh }}</span><span class="l">新表达</span></RouterLink>
        <RouterLink class="count-link" to="/library" :aria-label="`已收录 ${entries.length} 条，查看词库`"><span class="n">{{ entries.length }}</span><span class="l">已收录</span></RouterLink>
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

  <section aria-labelledby="map-title">
    <div class="section-head">
      <h2 id="map-title">场景</h2>
      <div class="legend" aria-hidden="true">
        <span v-for="level in masteryOrder" :key="level"><i :class="'dot m-' + level"></i>{{ masteryLabels[level] }}</span>
      </div>
    </div>
    <p v-if="entries.length" class="muted small">已掌握 {{ masteredShare }}%。点一个场景，查看这个场景下的全部表达，或开始演练。</p>

    <div v-for="group in groups" :key="group.name" class="scene-group">
      <h3>{{ group.name }}</h3>
      <div class="scene-grid">
        <RouterLink v-for="scene in group.scenes" :key="scene.id" class="scene-tile hued" :style="{ '--h': sceneHue(scene.id) }" :to="'/scene/' + scene.id">
          <span class="grad" aria-hidden="true"></span>
          <span class="tile-top">
            <span class="tile-icon" aria-hidden="true">{{ scene.icon }}</span>
            <span v-if="stats.get(scene.id)?.due" class="badge" :title="'待复习 ' + stats.get(scene.id)?.due">{{ stats.get(scene.id)?.due }}</span>
          </span>
          <span class="tile-name">{{ scene.name }}</span>
          <MasteryBar :stats="stats.get(scene.id) ?? emptyStats()" />
          <span class="tile-meta"><span class="count">{{ stats.get(scene.id)?.total ?? 0 }} 条</span><span class="cta">进入 →</span></span>
        </RouterLink>
      </div>
    </div>

    <div v-if="unsorted" class="scene-group">
      <h3>其他</h3>
      <div class="scene-grid">
        <RouterLink class="scene-tile" to="/library?scene=-">
          <span class="tile-top"><span class="tile-icon" aria-hidden="true">🗂️</span></span>
          <span class="tile-name">未分场景</span>
          <span class="tile-count muted">{{ unsorted.total }} 条</span>
          <MasteryBar :stats="unsorted" />
        </RouterLink>
      </div>
    </div>
    <p class="actions"><RouterLink class="button ghost" to="/scenes">＋ 新建或整理场景</RouterLink></p>
  </section>
</template>
