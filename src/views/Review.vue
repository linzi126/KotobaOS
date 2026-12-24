<script setup lang="ts">
import SentenceWords from '../components/SentenceWords.vue'
import WordPicture from '../components/WordPicture.vue'
import MarkedText from '../components/MarkedText.vue'
import { sizeClass } from '../text-size'
import type { Grade } from 'ts-fsrs'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import PracticeTabs from '../components/PracticeTabs.vue'
import SceneChips from '../components/SceneChips.vue'
import SpeakButton from '../components/SpeakButton.vue'
import { sameText } from '../data/entries'
import { gradeEntry, nextCard, todayCounts, undoReview, type ReviewOnly } from '../data/review'
import type { Entry, ReviewMode } from '../data/schema'
import { preferences } from '../data/settings'
import { clozeText, previewIntervals, ratings } from '../data/srs'
import { sceneById } from '../store'

const route = useRoute()
const sceneId = typeof route.query.scene === 'string' ? route.query.scene : undefined
const only = computed<ReviewOnly | undefined>(() => route.query.only === 'new' || route.query.only === 'due' ? route.query.only : undefined)
const scene = computed(() => sceneId ? sceneById.value.get(sceneId) : undefined)

const current = ref<{ entry: Entry; mode: ReviewMode }>()
const loading = ref(true)
const revealed = ref(false)
const answer = ref('')
const hint = ref(0)
const busy = ref(false)
const error = ref('')
const done = ref(0)
const remaining = ref<{ due: number; fresh: number }>()
const lastLog = ref<{ id: string; text: string }>()
const answerField = ref<HTMLInputElement>()
const speaker = ref<InstanceType<typeof SpeakButton>>()

const questions: Record<ReviewMode, string> = {
  recognize: '这是什么意思？',
  produce: '用日语怎么说？',
  cloze: '填入空白处的表达',
  legacy: '这是什么意思？',
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    const next = await nextCard(preferences.dailyNew, undefined, new Date(), sceneId, only.value)
    remaining.value = await todayCounts(preferences.dailyNew, undefined, new Date(), sceneId)
    current.value = next
  } catch {
    error.value = '读取复习队列失败，请刷新页面重试。'
  } finally {
    loading.value = false
    revealed.value = false
    answer.value = ''
    hint.value = 0
  }
}

const intervals = computed(() => current.value ? previewIntervals(current.value.entry.card) : [])
const typedCorrect = computed(() => {
  const entry = current.value?.entry
  if (!entry || !answer.value.trim()) return undefined
  return sameText(answer.value, entry.text) || (Boolean(entry.reading) && sameText(answer.value, entry.reading))
})
const hintText = computed(() => {
  const entry = current.value?.entry
  if (!entry || !hint.value) return ''
  const source = entry.reading || entry.text
  return [...source].slice(0, hint.value).join('') + '…'
})

function reveal() {
  if (!current.value || revealed.value) return
  revealed.value = true
  if (current.value.mode !== 'recognize') setTimeout(() => speaker.value?.play(), 50)
}

async function rate(grade: Grade) {
  if (!current.value || !revealed.value || busy.value) return
  busy.value = true
  try {
    const log = await gradeEntry(current.value.entry.id, grade, current.value.mode)
    lastLog.value = { id: log.id, text: current.value.entry.text }
    done.value++
    await load()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : '保存评分失败。'
  } finally {
    busy.value = false
  }
}

async function undo() {
  if (!lastLog.value || busy.value) return
  busy.value = true
  try {
    await undoReview(lastLog.value.id)
    lastLog.value = undefined
    done.value = Math.max(0, done.value - 1)
    await load()
  } finally {
    busy.value = false
  }
}

function onKey(event: KeyboardEvent) {
  const target = event.target as HTMLElement
  if (target.tagName === 'SELECT') return
  if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') {
    if (event.key === 'Enter' && !revealed.value) { event.preventDefault(); reveal() }
    return
  }
  if ((event.key === ' ' || event.key === 'Enter') && !revealed.value) { event.preventDefault(); reveal() }
  const rating = ratings.find(item => item.key === event.key)
  if (rating && revealed.value) rate(rating.grade)
}
watch(only, () => { done.value = 0; lastLog.value = undefined; void load() })
onMounted(() => { void load(); window.addEventListener('keydown', onKey) })
onUnmounted(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <PracticeTabs current="review" :scene-id="sceneId" />
  <header class="page-head">
    <div>
      <h1>{{ only === 'new' ? '学新表达' : only === 'due' ? '复习到期' : '复习' }}<template v-if="scene"> · {{ scene.name }}</template></h1>
      <p v-if="remaining && current" class="muted small">待复习 {{ remaining.due }} · 新表达 {{ remaining.fresh }} · 本次已完成 {{ done }}</p>
    </div>
    <button v-if="lastLog" type="button" class="ghost" :disabled="busy" @click="undo">撤销「{{ lastLog.text }}」</button>
  </header>

  <div v-if="remaining && current" class="review-progress" aria-hidden="true"><i :style="{ width: done / Math.max(1, done + remaining.due + remaining.fresh) * 100 + '%' }"></i></div>
  <p v-if="error" class="notice error" role="alert">{{ error }}</p>
  <p v-if="loading && !current" class="muted">正在准备…</p>

  <section v-else-if="!current" class="card done">
    <h2 v-if="only === 'new'">{{ done ? `完成 ${done} 条，今天的新表达学完了` : '今天没有要学的新表达' }}</h2>
    <h2 v-else>{{ done ? `完成 ${done} 条，今天的复习结束了` : '现在没有需要复习的表达' }}</h2>
    <p class="muted">新表达每天最多学 {{ preferences.dailyNew }} 条（可在设置中修改）。到期的表达会在合适的时间再出现。</p>
    <div class="actions">
      <RouterLink v-if="only && remaining && (only === 'new' ? remaining.due : remaining.fresh)" class="button primary" :to="{ path: '/review', query: { ...(sceneId ? { scene: sceneId } : {}), only: only === 'new' ? 'due' : 'new' } }">{{ only === 'new' ? `去复习到期的 ${remaining.due} 条` : `去学新表达 ${remaining.fresh} 条` }}</RouterLink>
      <RouterLink class="button" :class="only ? 'ghost' : 'primary'" to="/add">收录新表达</RouterLink>
      <RouterLink class="button ghost" :to="sceneId ? '/scene/' + sceneId : '/'">去场景演练</RouterLink>
    </div>
  </section>

  <section v-else class="card review-card" :aria-busy="busy">
    <div class="review-meta">
      <span class="pill">{{ current.entry.card.state === 0 ? '新表达' : '复习' }}</span>
      <SceneChips :ids="current.entry.sceneIds" />
    </div>
    <p v-show="!revealed" class="question">{{ questions[current.mode] }}</p>

    <div v-show="!revealed" class="prompt">
      <template v-if="current.mode === 'recognize' || current.mode === 'legacy'">
        <p v-if="preferences.showReading && current.entry.reading && current.entry.reading !== current.entry.text" class="reading" lang="ja">{{ current.entry.reading }}</p>
        <p class="target" :class="sizeClass(current.entry.text)" lang="ja">{{ current.entry.text }} <SpeakButton :text="current.entry.text" /></p>
      </template>
      <template v-else-if="current.mode === 'produce'">
        <WordPicture :key="current.entry.id" :entry="current.entry" />
        <p class="target zh" :class="sizeClass(current.entry.meaning)">{{ current.entry.meaning }}</p>
      </template>
      <template v-else>
        <p class="target sentence" lang="ja">{{ clozeText(current.entry) }}</p>
        <p v-if="current.entry.exampleMeaning" class="muted">{{ current.entry.exampleMeaning }}</p>
        <p class="muted">提示：{{ current.entry.meaning }}</p>
      </template>
    </div>

    <div v-if="!revealed && current.mode !== 'recognize' && current.mode !== 'legacy'" class="answer-box">
      <label class="field">
        <span class="label">写下你的答案（可选）</span>
        <input ref="answerField" v-model="answer" lang="ja" autocomplete="off" autocapitalize="off" spellcheck="false">
      </label>
      <button type="button" class="ghost small" @click="hint++">提示{{ hint ? '更多' : '' }}</button>
      <span v-if="hintText" class="hint" lang="ja">{{ hintText }}</span>
    </div>

    <div v-if="!revealed" class="actions">
      <button type="button" class="primary wide" @click="reveal">显示答案</button>
    </div>

    <div v-else class="answer">
      <p v-if="typedCorrect !== undefined" :class="typedCorrect ? 'ok' : 'miss'">{{ typedCorrect ? '写对了' : '你写的是：' + answer }}</p>
      <WordPicture :key="current.entry.id" :entry="current.entry" />
      <p v-if="current.entry.reading && current.entry.reading !== current.entry.text" class="reading" lang="ja">{{ current.entry.reading }}</p>
      <p class="target" :class="sizeClass(current.entry.text)" lang="ja">{{ current.entry.text }} <SpeakButton ref="speaker" :text="current.entry.text" /></p>
      <p class="meaning" :class="sizeClass(current.entry.meaning)">{{ current.entry.meaning || '（还没有中文意思）' }}</p>
      <div v-if="current.entry.example && current.mode !== 'cloze'" class="example">
        <p lang="ja"><MarkedText :sentence="current.entry.example" :word="current.entry.text" /> <SpeakButton :text="current.entry.example" label="朗读原句" /></p>
        <p v-if="current.entry.exampleMeaning" class="muted">{{ current.entry.exampleMeaning }}</p>
      </div>
      <div v-else-if="current.mode === 'cloze'" class="example">
        <p lang="ja"><MarkedText :sentence="current.entry.example" :word="current.entry.text" /></p>
        <p v-if="current.entry.exampleMeaning" class="muted">{{ current.entry.exampleMeaning }}</p>
      </div>
      <SentenceWords :key="current.entry.id" :entry="current.entry" />
      <p v-if="current.entry.note" class="note">{{ current.entry.note }}</p>
      <RouterLink class="small-link" :to="'/entry/' + current.entry.id">编辑这条</RouterLink>

      <div class="ratings" role="group" aria-label="记得怎么样">
        <button v-for="(rating, index) in ratings" :key="rating.grade" type="button" :class="'rate rate-' + rating.grade"
          :disabled="busy" @click="rate(rating.grade)">
          <span>{{ rating.label }}</span><small>{{ intervals[index] }}</small>
        </button>
      </div>
    </div>
  </section>
</template>
