<script setup lang="ts">
import { computed, onScopeDispose, ref, watch, watchEffect } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { liveQuery } from 'dexie'
import Papa from 'papaparse'
import { db } from '../data/db'
import { directSearchLimit, libraryTextMatches } from '../data/library-search'
import { includesText, knowledgeSearchFields } from '../data/search-keys'
import { rubyFor, rubyMode as mode } from '../data/ruby'
import ItemDeletion from '../components/ItemDeletion.vue'
import ItemExercises from '../components/ItemExercises.vue'
import ItemRelations from '../components/ItemRelations.vue'
import AbilityDetails from '../components/AbilityDetails.vue'
import RubyText from '../components/RubyText.vue'
import RubyEditor from '../components/RubyEditor.vue'
import { kinds, normalized, taxonomy } from '../data/organize'
import { editSelectedKnowledge, itemsWithTags, listTags, tagScope } from '../data/tags'
import ItemTags from './ItemTags.vue'
import UsageJournal from './UsageJournal.vue'
import { reviewDate, type StudyCard } from '../data/study-card'
import type { KnowledgeItem } from '../data/model'

const routeProps = defineProps<{ scene?: boolean }>()
const route = useRoute()
const router = useRouter()
const linkedId = computed(() => typeof route.query.item === 'string' ? route.query.item : '')

const query = ref('')
const type = ref('')
const tag = ref('')
const secondTag = ref('')
const additionalTags = ref<string[]>([])
const activeTagIds = computed(() => [...new Set([tag.value, secondTag.value, ...additionalTags.value].filter(Boolean))])
const onlyFavorites = ref(false)
const batchMode = ref(false)
const marked = ref<string[]>([])
const batchTag = ref('')
const batchRemoveTag = ref('')
const batchFavorite = ref('')
const batchSaving = ref(false)
const batchMessage = ref('')
const sort = ref<'updatedAt' | 'createdAt' | 'expression' | 'encounters' | 'stage'>('updatedAt')
const stage = ref('')
const page = ref(0)
const revealed = ref(new Set<string>())
const rows = ref<KnowledgeItem[]>()
const loadingRows = ref(false)
const active = ref<KnowledgeItem>()
const meanings = ref<{ id: string; zh: string; ja: string; qualifier: string; en?: string; dictionaryId?: string }[]>([])
const examples = ref<{ ja: string; zh: string }[]>([])
const encounters = ref<{ id: string; source: string; context: string }[]>([])
const failure = ref('')
const pageSize = 30
const visibleRows = computed(() => rows.value?.slice(0, pageSize) ?? [])
const memoryCards = ref(new Map<string, StudyCard>())
watchEffect(onCleanup => {
  const keys = visibleRows.value.map(row => [row.id, 'recall'])
  memoryCards.value = new Map()
  if (!keys.length) return
  const subscription = liveQuery(() => db.table<StudyCard>('cards').where('[itemId+mode]').anyOf(keys).toArray()).subscribe({
    next: cards => { memoryCards.value = new Map(cards.map(card => [card.itemId, card])) },
    error: () => { memoryCards.value = new Map() },
  })
  onCleanup(() => subscription.unsubscribe())
})

function memoryStatus(card: StudyCard | undefined) {
  if (!card) return '未排程'
  if (card.state.state === 0) return '待学习'
  const next = ' · 下次复习 ' + reviewDate(card.due)
  if (card.state.state === 3) return '重新学习' + next
  return (card.state.state === 2 ? '间隔复习中' : '学习中') + next
}
const currentPageIds = computed(() => new Set(visibleRows.value.map(row => row.id)))
const selectedOnPage = computed(() => marked.value.filter(id => currentPageIds.value.has(id)).length)
const allOnPage = computed(() => Boolean(selectedOnPage.value) && selectedOnPage.value === currentPageIds.value.size)
const conflictingTags = computed(() => Boolean(batchTag.value) && batchTag.value === batchRemoveTag.value)

function toggleAllOnPage() {
  marked.value = allOnPage.value
    ? marked.value.filter(id => !currentPageIds.value.has(id))
    : [...new Set([...marked.value, ...currentPageIds.value])]
}

function toggleBatch() {
  batchMode.value = !batchMode.value
  marked.value = []
  batchMessage.value = ''
}

async function applyBatch() {
  if (batchSaving.value || !marked.value.length || conflictingTags.value) return
  batchSaving.value = true
  batchMessage.value = ''
  try {
    const count = await editSelectedKnowledge(marked.value, {
      tagId: batchTag.value || undefined,
      removeTagId: batchRemoveTag.value || undefined,
      favorite: batchFavorite.value === '' ? undefined : batchFavorite.value === 'yes',
    })
    if (count) {
      marked.value = []
      batchMessage.value = '已更新 ' + count + ' 条知识。'
    }
  } catch (error) {
    batchMessage.value = error instanceof Error ? error.message : '批量编辑失败。'
  } finally { batchSaving.value = false }
}
const availableTags = ref(taxonomy)
const tagSubscription = liveQuery(() => listTags()).subscribe({
  next: value => { availableTags.value = value },
  error: () => { failure.value = '标签读取失败。' },
})
onScopeDispose(() => tagSubscription.unsubscribe())
const scenes = computed(() => availableTags.value.filter(label => label.dimension === 'scene'))
const roots = computed(() => scenes.value.filter(scene => !scenes.value.some(parent => parent.id === scene.parentId)))
const selectedScene = computed(() => scenes.value.find(scene => scene.id === tag.value))
const sceneChildren = computed(() => scenes.value.filter(scene => scene.parentId === selectedScene.value?.id))
const scenePath = computed(() => {
  const path = []
  const seen = new Set<string>()
  for (let node = selectedScene.value; node && !seen.has(node.id); node = scenes.value.find(scene => scene.id === node?.parentId)) {
    path.unshift(node)
    seen.add(node.id)
  }
  return path
})
const onlyWeak = ref(false)
watch([query, type, tag, secondTag, additionalTags, stage, onlyWeak, onlyFavorites, linkedId, () => routeProps.scene], () => { marked.value = [] })
const sceneCounts = ref<{ total: number; due: number; newItems: number; mastered: number; weak: Set<string> }>()

function chooseScene(id: string) {
  tag.value = id
  onlyWeak.value = false
  page.value = 0
}
watchEffect(onCleanup => {
  const id = tag.value
  const scope = tagScope(id, availableTags.value)
  sceneCounts.value = undefined
  if (!routeProps.scene || !id) return
  const subscription = liveQuery(async () => {
    const ids = [...await itemsWithTags(scope)]
    const rows = (await db.knowledge.bulkGet(ids)).filter(row => row !== undefined)
    const today = new Date().toISOString()
    const due = new Set<string>()
    const reviewed = new Set<string>()
    const weak = new Set<string>()
    await db.table('cards').where('itemId').anyOf(ids).each(card => {
      if (card.state.state !== 0) {
        reviewed.add(card.itemId)
        if (card.due <= today) due.add(card.itemId)
      }
      if (Number(card.state.lapses) > 0) weak.add(card.itemId)
    })
    return { total: rows.length, due: due.size, newItems: rows.filter(row => !reviewed.has(row.id)).length, mastered: rows.filter(row => row.stage >= 4).length, weak }
  }).subscribe({
    next: value => { sceneCounts.value = value },
    error: () => { failure.value = '场景统计读取失败。' },
  })
  onCleanup(() => subscription.unsubscribe())
})

watchEffect(onCleanup => {
  const text = normalized(query.value)
  const activeType = type.value
  const activeStage = stage.value
  const activeTags = activeTagIds.value
  const favorites = onlyFavorites.value
  const scoped = routeProps.scene
  const available = availableTags.value
  const weakIds = scoped && onlyWeak.value ? sceneCounts.value?.weak || new Set<string>() : undefined
  const directId = linkedId.value
  const sortKey = sort.value
  const offset = page.value * pageSize
  loadingRows.value = true
  const subscription = liveQuery(async () => {
    if (directId) {
      const item = await db.knowledge.get(directId)
      return item ? [item] : []
    }
    const tagMatches = await Promise.all(activeTags.map(id => itemsWithTags(scoped ? tagScope(id, available) : [id])))
    const matches = text ? await libraryTextMatches(text) : undefined
    const wordIds = matches?.wordIds
    const matchesRow = (row: KnowledgeItem) => tagMatches.every(ids => ids.has(row.id))
      && (!favorites || row.favorite)
      && (!weakIds || weakIds.has(row.id))
      && (!activeType || row.kind === activeType)
      && (!activeStage || row.stage === Number(activeStage))
      && (!matches || matches.relatedIds.has(row.id) || (wordIds ? wordIds.has(row.id) : includesText(row, knowledgeSearchFields, text)))
    const direction = sortKey === 'expression' ? 1 : -1
    if (wordIds && matches && wordIds.size + matches.relatedIds.size <= directSearchLimit) {
      const ids = [...new Set([...wordIds, ...matches.relatedIds])]
      const candidates = (await db.knowledge.bulkGet(ids)).filter((row): row is KnowledgeItem =>
        row !== undefined && row[sortKey] !== undefined && matchesRow(row))
      candidates.sort((left, right) => direction * (indexedDB.cmp(left[sortKey], right[sortKey]) || indexedDB.cmp(left.id, right.id)))
      return candidates.slice(offset, offset + pageSize + 1)
    }
    const index = db.knowledge.orderBy(sortKey)
    const records = direction === 1 ? index : index.reverse()
    return records.filter(matchesRow).offset(offset).limit(pageSize + 1).toArray()
  }).subscribe({
    next: value => {
      rows.value = value
      failure.value = ''
      loadingRows.value = false
      if (offset && !value.length) page.value = 0
    },
    error: () => { failure.value = '知识库读取失败。'; loadingRows.value = false },
  })
  onCleanup(() => subscription.unsubscribe())
})

async function show(item: KnowledgeItem, stillCurrent = () => true) {
  try {
    const detail = await Promise.all([
      db.table('meanings').where('itemId').equals(item.id).toArray(),
      db.table('examples').where('itemId').equals(item.id).toArray(),
      db.table('encounters').where('itemId').equals(item.id).reverse().limit(30).toArray(),
    ])
    if (!stillCurrent()) return
    ;[meanings.value, examples.value, encounters.value] = detail
    active.value = item
  } catch { failure.value = '知识详情读取失败。' }
}

watch(linkedId, async (id, _, onCleanup) => {
  if (!id) return
  const marker = { current: true }
  onCleanup(() => { marker.current = false })
  active.value = undefined
  try {
    const item = await db.knowledge.get(id)
    if (item && marker.current) await show(item, () => marker.current)
  } catch { if (marker.current) failure.value = '关联知识读取失败。' }
}, { immediate: true })

async function reportDeletion() {
  const deletedId = active.value?.id
  marked.value = marked.value.filter(id => id !== deletedId)
  active.value = undefined
  page.value = 0
  if (linkedId.value) await router.replace({ path: '/library' })
}

async function csv() {
  try {
    const output: string[][] = []
    await db.knowledge.orderBy('updatedAt').each(row => {
      output.push([row.expression, row.kana, row.kind, row.zh, row.ja, row.source, String(row.encounters), row.en || ''])
    })
    const content = Papa.unparse({ fields: ['expression', 'kana', 'kind', 'zh', 'ja', 'source', 'encounters', 'en'], data: output }, { escapeFormulae: true })
    const url = URL.createObjectURL(new Blob(['\uFEFF', content], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'kotoba-knowledge.csv'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  } catch { failure.value = '导出失败。' }
}
</script>

<template>
  <div class="page-heading">
    <h1>{{ routeProps.scene ? '场景学习' : '知识库' }}</h1>
    <RouterLink v-if="!routeProps.scene && visibleRows.length" class="inline-link workflow" to="/study">去复习</RouterLink>
  </div>
  <section v-if="routeProps.scene" class="panel workflow">
    <h2>选择学习场景</h2>
    <div v-if="scenePath.length" class="scene-picker" aria-label="当前场景路径">
      <button type="button" class="secondary" @click="chooseScene('')">全部场景</button>
      <button v-for="scene in scenePath" :key="scene.id" type="button" class="secondary"
        :aria-pressed="tag === scene.id" @click="chooseScene(scene.id)">{{ scene.label }}</button>
    </div>
    <div class="scene-picker" aria-label="可选场景">
      <button v-for="scene in selectedScene ? sceneChildren : roots" :key="scene.id" type="button" class="secondary"
        @click="chooseScene(scene.id)">{{ scene.label }}</button>
    </div>
    <dl v-if="sceneCounts" class="scene-stats">
      <div><dt>知识点</dt><dd>{{ sceneCounts.total }}</dd></div>
      <div><dt>待学习</dt><dd>{{ sceneCounts.newItems }}</dd></div>
      <div><dt>待复习</dt><dd>{{ sceneCounts.due }}</dd></div>
      <div><dt>L4 及以上</dt><dd>{{ sceneCounts.mastered }}</dd></div>
      <div><dt>有遗忘记录</dt><dd>{{ sceneCounts.weak.size }}</dd></div>
    </dl>
    <label v-if="onlyWeak || sceneCounts?.weak.size" class="check">
      <input v-model="onlyWeak" type="checkbox" @change="page = 0">只看有遗忘记录的知识
    </label>
    <RouterLink v-if="tag" class="action-link" :to="{ path: '/practice', query: { tag, extraTag: activeTagIds.filter(id => id !== tag) } }">开始场景练习</RouterLink>
  </section>
  <div v-if="linkedId" class="page-actions">
    <button class="secondary" type="button" @click="router.replace({ path: '/library' })">查看全部知识</button>
  </div>
  <section v-else class="panel workflow">
    <label>搜索知识<input v-model="query" placeholder="汉字、假名、释义或例句" @input="page = 0"></label>
    <details class="workflow" :open="routeProps.scene || undefined">
      <summary>筛选与管理</summary>
    <div class="form-grid">
      <label>类型<select v-model="type" @change="page = 0"><option value="">全部</option><option v-for="(label, key) in kinds" :key="key" :value="key">{{ label }}</option></select></label>
      <label>标签<select aria-label="标签" v-model="tag" @change="chooseScene(tag)"><option value="">全部</option><option v-for="label in availableTags" :key="label.id" :value="label.id">{{ label.label }}</option></select></label>
      <label>同时包含标签<select aria-label="同时包含标签" v-model="secondTag" @change="page = 0"><option value="">不限</option><option v-for="label in availableTags" :key="label.id" :value="label.id">{{ label.label }}</option></select></label>
      <label>排序<select aria-label="排序" v-model="sort" @change="page = 0"><option value="updatedAt">最近更新</option><option value="createdAt">最近收录</option><option value="expression">日语表达</option><option value="encounters">遇见次数</option><option value="stage">学习阶段</option></select></label>
      <label>学习阶段<select v-model="stage" @change="page = 0"><option value="">全部</option><option v-for="n in 6" :key="n" :value="String(n - 1)">L{{ n - 1 }}</option></select></label>
      <label>振假名<select aria-label="振假名" v-model="mode"><option value="full">全量</option><option value="smart">智能</option><option value="test">测试</option><option value="immersion">沉浸</option></select></label>
    </div>
    <details class="workflow">
      <summary>更多标签筛选</summary>
      <label>添加筛选标签
        <select :value="''" @change="additionalTags = [...new Set([...additionalTags, ($event.target as HTMLSelectElement).value])].filter(Boolean); page = 0">
          <option value="">请选择</option>
          <option v-for="label in availableTags.filter(label => !activeTagIds.includes(label.id))" :key="label.id" :value="label.id">{{ label.label }}</option>
        </select>
      </label>
      <div v-if="additionalTags.length" class="page-actions" aria-label="附加标签">
        <button v-for="id in additionalTags" :key="id" class="secondary" type="button"
          @click="additionalTags = additionalTags.filter(value => value !== id); page = 0">移除 {{ availableTags.find(label => label.id === id)?.label || id }}</button>
      </div>
    </details>
    <label class="check"><input v-model="onlyFavorites" type="checkbox" @change="page = 0">仅显示收藏</label>
    <div class="page-actions">
      <button class="secondary" type="button" @click="csv">导出知识 CSV</button>
      <button class="secondary" type="button" :disabled="batchSaving" :aria-pressed="batchMode" @click="toggleBatch">{{ batchMode ? '结束批量编辑' : '批量编辑' }}</button>
    </div>
    <form v-if="batchMode" class="workflow" @submit.prevent="applyBatch">
      <p aria-live="polite">已选 {{ marked.length }} 条 · 本页 {{ selectedOnPage }} 条</p>
      <div class="page-actions">
        <button type="button" class="secondary" :disabled="batchSaving || loadingRows || !visibleRows.length"
          @click="toggleAllOnPage">{{ allOnPage ? '取消本页选择' : '全选本页' }}</button>
        <button type="button" class="secondary" :disabled="batchSaving || !marked.length" @click="marked = []">清空选择</button>
      </div>
      <div class="form-grid">
        <label>批量添加标签<select v-model="batchTag" :disabled="batchSaving">
          <option value="">不添加</option><option v-for="label in availableTags" :key="label.id" :value="label.id">{{ label.label }}</option>
        </select></label>
        <label>批量移除词条标签<select v-model="batchRemoveTag" :disabled="batchSaving">
          <option value="">不移除</option><option v-for="label in availableTags" :key="label.id" :value="label.id">{{ label.label }}</option>
        </select></label>
        <label>批量收藏<select v-model="batchFavorite" :disabled="batchSaving">
          <option value="">保持原样</option><option value="yes">设为收藏</option><option value="no">取消收藏</option>
        </select></label>
      </div>
      <p v-if="conflictingTags" role="alert">添加与移除需要选择不同标签。</p>
      <button type="submit" :disabled="batchSaving || !marked.length || conflictingTags || (!batchTag && !batchRemoveTag && !batchFavorite)">应用修改</button>
    </form>
    <p v-if="batchMessage" role="status">{{ batchMessage }}</p>
    </details>
  </section>
  <p v-if="failure" role="alert">{{ failure }}</p>
  <p v-else-if="!rows">读取中…</p>
  <p v-else-if="!rows.length" class="panel inbox-row">没有匹配知识。<RouterLink to="/inbox">从收件箱整理</RouterLink></p>
  <template v-else>
    <article v-for="row in visibleRows" :key="row.id" class="panel inbox-row">
      <label v-if="batchMode && !linkedId" class="check">
        <input v-model="marked" type="checkbox" :value="row.id" :disabled="batchSaving || loadingRows">选择 <span lang="ja">{{ row.expression }}</span>
      </label>
      <h2 lang="ja">
        <ruby v-if="row.ruby.length && (mode === 'full' || (mode === 'smart' && row.stage < 3) || (mode === 'test' && revealed.has(row.id)))"><template v-for="(part, key) in row.ruby" :key="key">{{ part.text }}<rt>{{ part.reading }}</rt></template></ruby>
        <template v-else>{{ row.expression }}</template>
      </h2>
      <p>{{ row.zh || row.ja || row.en || '释义待补充' }}</p>
      <p class="muted">{{ memoryStatus(memoryCards.get(row.id)) }}</p>
      <button v-if="mode === 'test' && row.ruby.length" class="secondary" type="button" @click="revealed.has(row.id) ? revealed.delete(row.id) : revealed.add(row.id)">{{ revealed.has(row.id) ? '隐藏假名' : '显示假名' }}</button>
      <button type="button" class="secondary" @click="active?.id === row.id ? active = undefined : show(row)">{{ active?.id === row.id ? '收起详情' : '知识详情' }}</button>
      <div v-if="active?.id === row.id" class="workflow">
        <p class="muted">{{ kinds[row.kind] }} · L{{ row.stage }} · 遇见 {{ row.encounters }} 次</p>
        <RubyEditor :item="active" :text="active.expression" @saved="active = $event" />
        <div v-for="meaning in meanings" :key="meaning.id">
          <p>{{ meaning.zh }} <RubyText v-if="meaning.ja" :text="meaning.ja" :parts="rubyFor(active, meaning.ja)" :stage="active.stage" />
            {{ meaning.qualifier }} <span v-if="meaning.en" lang="en">{{ meaning.en }}</span>
            <a v-if="meaning.dictionaryId" href="./dictionary/NOTICE.txt" target="_blank" rel="noopener">JMdict</a>
          </p>
          <RubyEditor v-if="meaning.ja" :item="active" :text="meaning.ja" @saved="active = $event" />
        </div>
        <div v-for="(example, index) in examples" :key="index">
          <p><RubyText :text="example.ja" :parts="rubyFor(active, example.ja)" :stage="active.stage" /> {{ example.zh }}</p>
          <RubyEditor :item="active" :text="example.ja" @saved="active = $event" />
        </div>
        <div v-for="(collocation, index) in active.collocations" :key="index">
          <p><RubyText :text="collocation" :parts="rubyFor(active, collocation)" :stage="active.stage" /></p>
          <RubyEditor :item="active" :text="collocation" @saved="active = $event" />
        </div>
        <ItemTags :key="'ItemTags-' + active.id" :item-id="active.id" :meanings="meanings" />
        <ItemRelations :key="'ItemRelations-' + active.id" :item-id="active.id" />
        <ItemExercises :key="'exercises-' + active.id" :item-id="active.id" />
        <AbilityDetails :key="'AbilityDetails-' + active.id" :item-id="active.id" />
        <UsageJournal :key="'UsageJournal-' + active.id" :item-id="active.id" />
        <h3>遇见记录</h3>
        <div v-for="record in encounters" :key="record.id" class="encounter-record"><p class="raw-text"><RubyText :text="record.context" :parts="rubyFor(active, record.context)" :stage="active.stage" /></p>
          <RubyEditor :item="active" :text="record.context" @saved="active = $event" />
          <p class="muted">{{ record.source }}</p></div>
        <ItemDeletion :key="'delete-' + active.id" :item-id="active.id" :expression="active.expression" @deleted="reportDeletion" />
      </div>
    </article>
    <div class="pager">
      <button type="button" class="secondary" :disabled="!page || loadingRows" @click="page--">上一页</button>
      <span>第 {{ page + 1 }} 页</span>
      <button type="button" class="secondary" :disabled="rows.length <= pageSize || loadingRows" @click="page++">下一页</button>
    </div>
  </template>
</template>
