<script setup lang="ts">
import WordPicture from '../components/WordPicture.vue'
import MarkedText from '../components/MarkedText.vue'
import { sizeClass } from '../text-size'
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import SpeakButton from '../components/SpeakButton.vue'
import { sameText } from '../data/entries'
import { reviewSoon } from '../data/review'
import type { Entry } from '../data/schema'
import { entries, sceneById } from '../store'

const route = useRoute()
const id = String(route.params.id)
const scene = computed(() => sceneById.value.get(id))

type Direction = 'produce' | 'recognize'
const direction = ref<Direction>('produce')
const queue = ref<Entry[]>([])
const index = ref(0)
const revealed = ref(false)
const answer = ref('')
const results = ref<{ entry: Entry; known: boolean }[]>([])
const started = ref(false)
const saved = ref(false)

function shuffle<T>(items: T[]) {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

const pool = computed(() => entries.value.filter(entry => entry.sceneIds.includes(id)))
const withMeaning = computed(() => pool.value.filter(entry => entry.meaning.trim()).length)

function start(size?: number) {
  const items = direction.value === 'produce' ? pool.value.filter(entry => entry.meaning.trim()) : pool.value
  queue.value = shuffle(items).slice(0, size ?? items.length)
  index.value = 0
  results.value = []
  revealed.value = false
  answer.value = ''
  started.value = true
  saved.value = false
}

const current = computed(() => queue.value[index.value])
const finished = computed(() => started.value && index.value >= queue.value.length)
const unknown = computed(() => results.value.filter(result => !result.known))
const typedCorrect = computed(() => {
  const entry = current.value
  if (!entry || !answer.value.trim() || direction.value !== 'produce') return undefined
  return sameText(answer.value, entry.text) || (Boolean(entry.reading) && sameText(answer.value, entry.reading))
})

function mark(known: boolean) {
  if (!current.value) return
  results.value.push({ entry: current.value, known })
  index.value++
  revealed.value = false
  answer.value = ''
}

async function saveUnknown() {
  await reviewSoon(unknown.value.map(result => result.entry.id))
  saved.value = true
}
</script>

<template>
  <header class="page-head">
    <div>
      <p class="kicker"><RouterLink :to="'/scene/' + id">{{ scene?.name ?? '场景' }}</RouterLink></p>
      <h1>场景演练</h1>
    </div>
    <span v-if="started && !finished" class="muted">{{ index + 1 }} / {{ queue.length }}</span>
  </header>

  <section v-if="!started" class="card">
    <p>假设你正在「{{ scene?.name }}」。按提示把这个场景里收录的表达调出来。演练不改变复习计划，没想起来的可以在结束时加入今天的复习。</p>
    <div class="segmented" role="radiogroup" aria-label="方向">
      <button type="button" role="radio" :aria-checked="direction === 'produce'" :class="{ on: direction === 'produce' }" @click="direction = 'produce'">看中文 → 说日语</button>
      <button type="button" role="radio" :aria-checked="direction === 'recognize'" :class="{ on: direction === 'recognize' }" @click="direction = 'recognize'">看日语 → 想意思</button>
    </div>
    <p v-if="direction === 'produce' && withMeaning < pool.length" class="hint">{{ pool.length - withMeaning }} 条还没有中文意思，不会出现在「说日语」里。</p>
    <div class="actions">
      <button type="button" class="primary" :disabled="direction === 'produce' ? !withMeaning : !pool.length" @click="start(10)">演练 10 条</button>
      <button type="button" class="ghost" :disabled="direction === 'produce' ? !withMeaning : !pool.length" @click="start()">全部（{{ direction === 'produce' ? withMeaning : pool.length }}）</button>
    </div>
  </section>

  <section v-else-if="finished" class="card done">
    <h2>演练完成：{{ results.length - unknown.length }} / {{ results.length }} 条能调出来</h2>
    <template v-if="unknown.length">
      <p class="muted">还不熟的：</p>
      <ul class="plain-list">
        <li v-for="result in unknown" :key="result.entry.id"><RouterLink :to="'/entry/' + result.entry.id" lang="ja">{{ result.entry.text }}</RouterLink> — {{ result.entry.meaning }}</li>
      </ul>
      <button v-if="!saved" type="button" class="primary" @click="saveUnknown">把这些加入今天的复习</button>
      <p v-else class="notice success" role="status">已加入今天的复习（新表达会按每日新词顺序出现）。</p>
    </template>
    <div class="actions">
      <button type="button" class="ghost" @click="started = false">再来一轮</button>
      <RouterLink class="button ghost" :to="'/scene/' + id">回到场景</RouterLink>
    </div>
  </section>

  <section v-else-if="current" class="card review-card">
    <p v-show="!revealed" class="question">{{ direction === 'produce' ? `在${scene?.name ?? '这个场景'}里，你会怎么说？` : '这是什么意思？' }}</p>
    <div v-show="!revealed" class="prompt">
      <WordPicture v-if="direction === 'produce'" :key="current.id" :entry="current" />
      <p v-if="direction === 'produce'" class="target zh" :class="sizeClass(current.meaning)">{{ current.meaning }}</p>
      <p v-else class="target" :class="sizeClass(current.text)" lang="ja">{{ current.text }} <SpeakButton :text="current.text" /></p>
    </div>
    <label v-if="direction === 'produce' && !revealed" class="field">
      <span class="label">写下或说出来（可选）</span>
      <input v-model="answer" lang="ja" autocomplete="off" spellcheck="false" @keydown.enter.prevent="revealed = true">
    </label>
    <div v-if="!revealed" class="actions"><button type="button" class="primary wide" @click="revealed = true">看答案</button></div>
    <div v-else class="answer">
      <p v-if="typedCorrect !== undefined" :class="typedCorrect ? 'ok' : 'miss'">{{ typedCorrect ? '写对了' : '你写的是：' + answer }}</p>
      <WordPicture :key="current.id" :entry="current" />
      <p v-if="current.reading && current.reading !== current.text" class="reading" lang="ja">{{ current.reading }}</p>
      <p class="target" :class="sizeClass(current.text)" lang="ja">{{ current.text }} <SpeakButton :text="current.text" /></p>
      <p class="meaning">{{ current.meaning }}</p>
      <p v-if="current.example" class="example" lang="ja"><MarkedText :sentence="current.example" :word="current.text" /></p>
      <p v-if="current.note" class="note">{{ current.note }}</p>
      <div class="ratings two">
        <button type="button" class="rate rate-1" @click="mark(false)">还不熟</button>
        <button type="button" class="rate rate-3" @click="mark(true)">能调出来</button>
      </div>
    </div>
  </section>
</template>
