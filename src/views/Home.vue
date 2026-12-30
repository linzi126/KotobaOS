<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import MasteryBar from '../components/MasteryBar.vue'
import SceneMark from '../components/SceneMark.vue'
import SearchBox from '../components/SearchBox.vue'
import SearchHits from '../components/SearchHits.vue'
import ToolLink from '../components/ToolLink.vue'
import { db } from '../data/db'
import { todayCounts } from '../data/review'
import { emptyStats, groupScenes } from '../data/scenes'
import { searchEntries } from '../data/search'
import { backupOverdue, preferences } from '../data/settings'
import { useSearchQuery } from '../search-query'
import { syncConfig, syncStatus } from '../sync-runner'
import { entries, loaded, now, scenes, stats } from '../store'

const query = useSearchQuery()
const hits = computed(() => searchEntries(entries.value, query.value))

const today = ref<{ due: number; fresh: number }>()
watch([entries, now, () => preferences.dailyNew], async () => { today.value = await todayCounts(preferences.dailyNew) }, { immediate: true })

// 场景筛选：默认只显示有收录的场景，可切到「全部」；选择记在本机。一条都没收录时显示全部。
type SceneFilter = 'used' | 'all'
const sceneFilter = ref<SceneFilter>((() => { try { return localStorage.getItem('kotoba-scene-filter') === 'all' ? 'all' : 'used' } catch { return 'used' } })())
watch(sceneFilter, value => { try { localStorage.setItem('kotoba-scene-filter', value) } catch { /* 只在本页有效 */ } })
const usedScenes = computed(() => scenes.value.filter(scene => (stats.value.get(scene.id)?.total ?? 0) > 0))
const showFilter = computed(() => usedScenes.value.length > 0)
// 只看有收录的场景时数量少，不再分组。
const groups = computed(() => showFilter.value && sceneFilter.value === 'used' ? [{ name: '', scenes: usedScenes.value }] : groupScenes(scenes.value))
const unsorted = computed(() => stats.value.get(''))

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
  <SearchBox v-if="entries.length" v-model="query" class="home-search" />
  <template v-if="entries.length && query.trim()">
    <SearchHits :hits="hits.slice(0, 20)" :query="query" />
    <p v-if="hits.length > 20"><RouterLink class="quiet-link" :to="{ path: '/library', query: { q: query } }">查看全部 {{ hits.length }} 条</RouterLink></p>
  </template>

  <template v-else>
  <section v-if="migration && !migrationHidden" class="card banner" role="status">
    <div>
      <h2>已迁移旧版词库</h2>
      <p class="muted">{{ migration.entries }} 条表达和学习进度已转入 {{ migration.scenes }} 个场景。没有中文意思的词，可以在「设置 → AI 聊天补全」里批量补。旧数据原样保留在本机。</p>
    </div>
    <button type="button" class="ghost" @click="hideMigration">知道了</button>
  </section>

  <!-- 今天要做的事装在图标那个口袋里，上沿露出两张单词卡。 -->
  <section class="today" aria-label="今天的练习">
    <div class="today-body">
      <div class="today-title">
        <h1>今天</h1>
        <span>{{ date }}</span>
      </div>
      <nav v-if="today" class="today-counts" aria-label="今天">
        <RouterLink class="count-link" to="/review?only=due" :aria-label="`待复习 ${today.due} 条，开始复习`"><span class="n">{{ today.due }}</span><span class="l">待复习</span></RouterLink>
        <RouterLink class="count-link" to="/review?only=new" :aria-label="`新表达 ${today.fresh} 条，开始学习`"><span class="n">{{ today.fresh }}</span><span class="l">新表达</span></RouterLink>
        <RouterLink class="count-link" to="/library" :aria-label="`已收录 ${entries.length} 条，查看词库`"><span class="n">{{ entries.length }}</span><span class="l">已收录</span></RouterLink>
      </nav>
      <RouterLink v-if="today && (today.due || today.fresh)" class="button" to="/review">开始复习</RouterLink>
      <p v-else-if="loaded && entries.length">今天的复习完成了</p>
      <RouterLink v-if="loaded && !entries.length" class="button" to="/add">收录第一条表达</RouterLink>
    </div>
  </section>

  <nav class="tools" aria-label="练习工具">
    <ToolLink to="/dictation" icon="pen" label="听写" tone="coral" />
    <ToolLink to="/listen" icon="headphones" label="连续朗读" tone="amber" />
    <ToolLink to="/read?tab=featured" icon="book" label="精选短文" tone="green" />
    <ToolLink to="/jlpt" icon="cap" label="JLPT 选词" tone="blue" />
  </nav>

  <p v-if="loaded && entries.length && !syncConfig && backupOverdue()" class="hint">
    已经两周没有备份了，<RouterLink to="/settings">去备份或连接 GitHub</RouterLink>
  </p>
  <p v-else-if="syncConfig && syncStatus.at && now.getTime() - Date.parse(syncStatus.at) > 3 * 86_400_000" class="hint">
    超过三天没有同步成功了，<RouterLink to="/settings">去看看原因</RouterLink>
  </p>

  <section aria-labelledby="map-title">
    <div class="section-head">
      <h2 id="map-title">场景</h2>
      <div v-if="showFilter" class="segmented scene-switch" role="radiogroup" aria-label="显示哪些场景">
        <button type="button" role="radio" :aria-checked="sceneFilter === 'used'" :class="{ on: sceneFilter === 'used' }" @click="sceneFilter = 'used'">有收录（{{ usedScenes.length }}）</button>
        <button type="button" role="radio" :aria-checked="sceneFilter === 'all'" :class="{ on: sceneFilter === 'all' }" @click="sceneFilter = 'all'">全部（{{ scenes.length }}）</button>
      </div>
    </div>

    <div v-for="group in groups" :key="group.name" class="scene-group">
      <h3 v-if="group.name">{{ group.name }}</h3>
      <div class="scene-grid">
        <RouterLink v-for="scene in group.scenes" :key="scene.id" class="scene-tile" :to="'/scene/' + scene.id">
          <SceneMark :icon="scene.icon" :name="scene.name" :group="scene.group" />
          <span class="tile-name">{{ scene.name }}</span>
          <span class="tile-meta">{{ stats.get(scene.id)?.total ?? 0 }} 条<b v-if="stats.get(scene.id)?.due">{{ stats.get(scene.id)?.due }} 待复习</b></span>
          <MasteryBar v-if="stats.get(scene.id)?.total" :stats="stats.get(scene.id) ?? emptyStats()" />
        </RouterLink>
      </div>
    </div>

    <div v-if="unsorted" class="scene-group">
      <h3>其他</h3>
      <div class="scene-grid">
        <RouterLink class="scene-tile" to="/library?scene=-">
          <SceneMark icon="他" name="未分场景" group="" />
          <span class="tile-name">未分场景</span>
          <span class="tile-meta">{{ unsorted.total }} 条</span>
          <MasteryBar :stats="unsorted" />
        </RouterLink>
      </div>
    </div>
    <p><RouterLink class="quiet-link" to="/scenes"><AppIcon name="plus" />新建或整理场景</RouterLink></p>
  </section>
  </template>
</template>
