<script setup lang="ts">
import WordPicture from '../components/WordPicture.vue'
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import ScenePicker from '../components/ScenePicker.vue'
import SpeakButton from '../components/SpeakButton.vue'
import {
  deckWordText, freqLabels, importDeckWords, jlptLevels, lastDeckImport, loadLevel, undoDeckImport,
  type DeckWord, type JlptLevel,
} from '../data/jlpt-deck'
import { normalized } from '../data/search-keys'
import { preferences } from '../data/settings'
import { entries } from '../store'

const route = useRoute()
const router = useRouter()
const initial = String(route.query.level ?? '').toUpperCase()
const level = ref<JlptLevel>((jlptLevels as readonly string[]).includes(initial) ? initial as JlptLevel : 'N5')
const words = shallowRef<DeckWord[]>([])
const loading = ref(false)
const error = ref('')
const query = ref('')
const freq = ref<0 | 1 | 2 | 3>(0)
const hideAdded = ref(true)
const limit = ref(100)
const selected = ref(new Set<string>())
const sceneIds = ref<string[]>([])
const confirming = ref(false)
const busy = ref(false)
const message = ref('')
const undoInfo = ref<Awaited<ReturnType<typeof lastDeckImport>>>()

async function load() {
  loading.value = true
  error.value = ''
  try { words.value = await loadLevel(level.value) }
  catch (cause) { words.value = []; error.value = cause instanceof Error ? cause.message : 'JLPT 词库打不开。' }
  finally { loading.value = false }
}
watch(level, value => {
  freq.value = 0; limit.value = 100; selected.value = new Set(); confirming.value = false
  void router.replace({ query: { level: value } })
  void load()
})
watch([query, freq, hideAdded], () => { limit.value = 100 })
onMounted(async () => { await load(); undoInfo.value = await lastDeckImport() })

const collected = computed(() => new Set(entries.value.map(entry => normalized(entry.text))))
function isCollected(word: DeckWord) { return collected.value.has(normalized(deckWordText(word))) }
const hasFreq = computed(() => words.value.some(word => word.freq))
const addedCount = computed(() => words.value.filter(isCollected).length)
const results = computed(() => {
  const key = normalized(query.value.trim())
  return words.value.filter(word => {
    if (freq.value && word.freq !== freq.value) return false
    if (hideAdded.value && isCollected(word)) return false
    if (!key) return true
    return [word.text, word.reading, word.meaning].some(value => normalized(value).includes(key))
  })
})
const picked = computed(() => words.value.filter(word => selected.value.has(word.id)))
const pickedNew = computed(() => picked.value.filter(word => !isCollected(word)).length)

function toggle(word: DeckWord) {
  const next = new Set(selected.value)
  if (next.has(word.id)) next.delete(word.id)
  else next.add(word.id)
  selected.value = next
  confirming.value = false
}
function selectFirst(count: number) {
  const next = new Set(selected.value)
  for (const word of results.value.filter(item => !isCollected(item)).slice(0, count)) next.add(word.id)
  selected.value = next
  confirming.value = false
}
function clearSelection() { selected.value = new Set(); confirming.value = false }

async function confirmImport() {
  busy.value = true
  message.value = ''
  try {
    const result = await importDeckWords(picked.value, sceneIds.value)
    message.value = `已加入学习 ${result.added} 个` + (result.merged ? `，${result.merged} 个已在词库，只补了空着的内容和场景` : '') + '。新词会按每日新词上限出现在复习里。'
    selected.value = new Set()
    confirming.value = false
    undoInfo.value = await lastDeckImport()
  } catch (cause) {
    message.value = cause instanceof Error ? cause.message : '加入失败，没有写入任何内容。'
  } finally { busy.value = false }
}

async function undo() {
  busy.value = true
  try {
    const result = await undoDeckImport()
    message.value = `已撤销：移除 ${result.removed} 个` + (result.restored ? `，还原 ${result.restored} 个` : '') + (result.kept ? `；${result.kept} 个已经复习或修改过，保留不动` : '') + '。'
    undoInfo.value = undefined
  } finally { busy.value = false }
}
</script>

<template>
  <header class="page-head">
    <div>
      <h1>JLPT 词库</h1>
      <p class="muted small">N5–N1 约一万词，挑想学的加入复习。</p>
    </div>
    <RouterLink class="button ghost" to="/library">我的词库</RouterLink>
  </header>

  <div class="chips" role="tablist" aria-label="级别">
    <button v-for="item in jlptLevels" :key="item" type="button" role="tab" class="chip" :class="{ on: level === item }"
      :aria-selected="level === item" @click="level = item">{{ item }}</button>
  </div>

  <section class="filters" aria-label="检索与筛选">
    <input v-model="query" type="search" class="search" placeholder="搜索日语、读音、中文…" aria-label="搜索 JLPT 单词">
    <div class="filter-row">
      <select v-if="hasFreq" v-model.number="freq" aria-label="真题频度">
        <option :value="0">全部频度</option>
        <option :value="1">高频</option>
        <option :value="2">中频</option>
        <option :value="3">低频</option>
      </select>
      <label class="check"><input v-model="hideAdded" type="checkbox"> 隐藏已收录</label>
    </div>
  </section>

  <p v-if="error" class="notice error" role="alert">{{ error }} <button type="button" class="link" @click="load">重试</button></p>
  <p v-else-if="loading" class="muted" role="status">正在打开 {{ level }}…</p>
  <p v-else class="muted small" role="status">
    {{ level }} 共 {{ words.length }} 个，已收录 {{ addedCount }} 个 · 显示 {{ results.length }} 个
  </p>

  <p v-if="message" class="notice" role="status">{{ message }}</p>
  <p v-if="undoInfo && !confirming" class="muted small">
    上次加入了 {{ undoInfo.added }} 个<template v-if="undoInfo.merged">、补充了 {{ undoInfo.merged }} 个</template>。
    <button type="button" class="link" :disabled="busy" @click="undo">撤销上次加入</button>
  </p>

  <ul class="deck-list">
    <li v-for="word in results.slice(0, limit)" :key="word.id" class="deck-row" :class="{ on: selected.has(word.id) }">
      <label class="deck-pick">
        <input type="checkbox" :checked="selected.has(word.id)" :disabled="isCollected(word)" :aria-label="'选择 ' + word.text" @change="toggle(word)">
        <span class="deck-main">
          <span class="deck-word" lang="ja">{{ word.text }}</span>
          <span v-if="word.reading && preferences.showReading" class="deck-reading" lang="ja">{{ word.reading }}</span>
          <span class="deck-tags">
            <span v-if="word.freq" class="chip small">{{ freqLabels[word.freq] }}</span>
            <span v-if="word.pos" class="chip small">{{ word.pos }}</span>
            <span v-if="isCollected(word)" class="chip small done">已收录</span>
          </span>
          <span class="deck-meaning">{{ word.meaning }}</span>
          <span v-if="word.example" class="deck-example"><span lang="ja">{{ word.example }}</span> <span class="muted">{{ word.exampleMeaning }}</span></span>
        </span>
      </label>
      <WordPicture :entry="{ text: word.text, kind: 'word' }" />
      <SpeakButton :text="deckWordText(word)" :label="'朗读 ' + word.text" />
    </li>
  </ul>
  <div v-if="results.length > limit" class="actions"><button type="button" class="ghost" @click="limit += 200">显示更多（还有 {{ results.length - limit }} 个）</button></div>
  <p v-if="!loading && !error && !results.length" class="empty">没有符合条件的单词。</p>

  <section class="deck-bar" aria-label="加入学习">
    <template v-if="!confirming">
      <span>已选 {{ selected.size }} 个</span>
      <button type="button" class="ghost" @click="selectFirst(10)">前 10 个</button>
      <button type="button" class="ghost" @click="selectFirst(30)">前 30 个</button>
      <button v-if="selected.size" type="button" class="link" @click="clearSelection">清空</button>
      <button type="button" class="primary" :disabled="!selected.size" @click="confirming = true">加入学习…</button>
    </template>
    <template v-else>
      <div class="deck-confirm">
        <p><strong>将加入 {{ pickedNew }} 个新词</strong><template v-if="picked.length > pickedNew">，{{ picked.length - pickedNew }} 个已在词库</template>。
          可以顺便放进场景（可不选）：</p>
        <ScenePicker v-model="sceneIds" />
        <div class="actions">
          <button type="button" class="primary" :disabled="busy" @click="confirmImport">确认加入</button>
          <button type="button" class="ghost" :disabled="busy" @click="confirming = false">返回</button>
        </div>
      </div>
    </template>
  </section>

  <p class="muted small credit">
    词表来自「【egg rolls】JLPT N1-N5 一万词」（5mdld/anki-jlpt-decks），CC BY-NC 4.0，仅限非商业使用；级别与频度仅供参考。
  </p>
</template>
