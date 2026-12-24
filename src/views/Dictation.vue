<script setup lang="ts">
import WordPicture from '../components/WordPicture.vue'
import MarkedText from '../components/MarkedText.vue'
import { sizeClass } from '../text-size'
import { computed, nextTick, onUnmounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import AppIcon from '../components/AppIcon.vue'
import PracticeTabs from '../components/PracticeTabs.vue'
import SpeakButton from '../components/SpeakButton.vue'
import { canDictate, dictationCorrect, dictationDiff, dictationSpeech, dictationTip, isLearned, loadDictation, pickDictation, recordDictation } from '../data/dictation'
import { reviewSoon } from '../data/review'
import type { Entry } from '../data/schema'
import { preferences, savePreferences } from '../data/settings'
import { speak, stopSpeaking } from '../data/speech'
import { entries, loaded, sceneById } from '../store'

const roundSize = 10
const route = useRoute()
const sceneId = typeof route.query.scene === 'string' ? route.query.scene : ''
const scene = computed(() => sceneById.value.get(sceneId))

// —— 范围 ——
const pool = computed(() => entries.value.filter(entry => canDictate(entry) && (!sceneId || entry.sceneIds.includes(sceneId))))
const learned = computed(() => pool.value.filter(isLearned))
const chosen = ref<'learned' | 'all'>()
const scope = computed(() => chosen.value ?? (learned.value.length ? 'learned' : 'all'))
const candidates = computed(() => scope.value === 'learned' ? learned.value : pool.value)

// —— 一轮听写：写错的排到最后再听一次，直到写对 ——
const phase = ref<'ready' | 'playing' | 'done'>('ready')
const queue = ref<Entry[]>([])
const total = ref(0)
const missed = ref<Entry[]>([])
const passed = ref(0)
const current = computed(() => queue.value[0])
const answer = ref('')
const revealed = ref(false)
const hints = ref(0)
const field = ref<HTMLInputElement>()
const nextButton = ref<HTMLButtonElement>()

const correct = computed(() => Boolean(current.value) && dictationCorrect(answer.value, current.value!))
const diff = computed(() => revealed.value && !correct.value && current.value ? dictationDiff(answer.value, current.value) : undefined)
const tip = computed(() => revealed.value && current.value ? dictationTip(answer.value, current.value) : '')
const hintText = computed(() => {
  const entry = current.value
  if (!entry || !hints.value) return ''
  const kana = [...(entry.reading || entry.text)]
  const first = `${kana.length} 个假名，「${kana[0]}」开头`
  if (!entry.meaning) return first
  return hints.value === 1 ? entry.meaning : entry.meaning + ' · ' + first
})
const maxHints = computed(() => current.value?.meaning ? 2 : 1)

const sounding = ref(false)
const soundError = ref('')
let playRun = 0
async function play(slow = false) {
  const entry = current.value
  if (!entry) return
  const run = ++playRun
  sounding.value = true
  soundError.value = ''
  try { await speak(dictationSpeech(entry), preferences.speech, preferences.speechRate * (slow ? 0.65 : 1)) }
  catch (cause) { if (run === playRun) soundError.value = cause instanceof Error ? cause.message : '播放失败。' }
  finally { if (run === playRun) sounding.value = false }
}
onUnmounted(stopSpeaking)

function start(list = pickDictation(candidates.value, roundSize, loadDictation())) {
  if (!list.length) return
  queue.value = [...list]
  total.value = list.length
  missed.value = []
  passed.value = 0
  phase.value = 'playing'
  ask()
}
function ask() {
  answer.value = ''
  revealed.value = false
  hints.value = 0
  void nextTick(() => field.value?.focus())
  void play()
}
function check(event?: Event) {
  // 日语输入法按回车是确认候选字，不是交卷。
  if ((event as KeyboardEvent | undefined)?.isComposing || revealed.value || !current.value) return
  revealed.value = true
  // 写错时再放一遍，把声音和正确写法对上。
  if (answer.value.trim() && !correct.value) void play()
  void nextTick(() => nextButton.value?.focus())
}
function next(ok: boolean) {
  const entry = current.value
  if (!entry || !revealed.value) return
  const again = missed.value.some(item => item.id === entry.id)
  queue.value.shift()
  if (!again) {
    recordDictation(entry.id, ok)
    if (ok) passed.value++
    else {
      missed.value.push(entry)
      void reviewSoon([entry.id])
    }
  }
  if (!ok) queue.value.push(entry)
  proceed()
}
/** 放不出声音时跳过：不算对也不算错。 */
function skip() {
  queue.value.shift()
  total.value--
  proceed()
}
function proceed() {
  if (queue.value.length) return ask()
  stopSpeaking()
  phase.value = 'done'
}
const turnOnSpeech = () => savePreferences({ speech: 'auto' })
</script>

<template>
  <PracticeTabs current="dictation" :scene-id="sceneId" />
  <header class="page-head">
    <h1>听写<template v-if="scene"> · {{ scene.name }}</template></h1>
    <span v-if="phase === 'playing'" class="muted small">还剩 {{ queue.length }} 个</span>
  </header>

  <section v-if="preferences.speech === 'off'" class="card done">
    <h2>听写需要声音</h2>
    <p class="muted">朗读现在是关闭的。</p>
    <div class="actions"><button type="button" class="primary" @click="turnOnSpeech">打开朗读</button></div>
  </section>

  <section v-else-if="loaded && !pool.length" class="card done">
    <h2>还没有可以听写的单词</h2>
    <p class="muted">{{ scene ? '这个场景里还没有单词或短语。' : '收录单词或短语后，就能在这里听写。' }}</p>
    <div class="actions"><RouterLink class="button primary" :to="sceneId ? '/add?scene=' + sceneId : '/add'">去收录</RouterLink></div>
  </section>

  <section v-else-if="phase === 'ready' && loaded" class="card done">
    <span class="sound-mark" aria-hidden="true"><AppIcon name="speaking" /></span>
    <h2>听发音，写出单词</h2>
    <p class="muted">写汉字或假名都可以，写错的会再听一次，并排进今天的复习。</p>
    <div v-if="learned.length && learned.length < pool.length" class="segmented" role="radiogroup" aria-label="听写范围">
      <button type="button" role="radio" :aria-checked="scope === 'learned'" :class="{ on: scope === 'learned' }" @click="chosen = 'learned'">学过的（{{ learned.length }}）</button>
      <button type="button" role="radio" :aria-checked="scope === 'all'" :class="{ on: scope === 'all' }" @click="chosen = 'all'">全部（{{ pool.length }}）</button>
    </div>
    <div class="actions"><button type="button" class="primary wide" @click="start()">开始听写 {{ Math.min(roundSize, candidates.length) }} 个</button></div>
  </section>

  <template v-else-if="phase === 'playing' && current">
    <div class="review-progress" aria-hidden="true"><i :style="{ width: (total - queue.length) / Math.max(1, total) * 100 + '%' }"></i></div>
    <form class="card review-card dictation" @submit.prevent="check()">
      <div v-show="!revealed" class="listen">
        <button type="button" class="listen-button" :class="{ sounding }" aria-label="再听一遍" @click="play()"><AppIcon :name="sounding ? 'speaking' : 'speaker'" /></button>
        <div class="listen-tools">
          <button type="button" class="ghost small" @click="play(true)">慢速</button>
          <button v-if="hints < maxHints" type="button" class="ghost small" @click="hints++">{{ hints ? '再提示' : '提示' }}</button>
        </div>
        <p class="hint" role="status">{{ hintText }}</p>
      </div>

      <template v-if="!revealed">
        <label class="field">
          <span class="label">写下听到的单词</span>
          <input ref="field" v-model="answer" class="dictation-input" lang="ja" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"
            enterkeyhint="done" @keydown.enter.prevent="check($event)">
        </label>
        <div class="actions"><button type="submit" class="wide" :class="{ primary: answer.trim() }">{{ answer.trim() ? '核对' : '写在纸上了，看答案' }}</button></div>
      </template>

      <div v-else class="answer">
        <p v-if="answer.trim()" role="status" :class="correct ? 'ok' : 'miss'">{{ correct ? '写对了' : '你写的是：' + answer }}</p>
        <WordPicture :key="current.id" :entry="current" />
        <p v-if="diff" class="reading dictation-diff" lang="ja"><span v-for="(part, index) in diff" :key="index" :class="{ off: !part.ok }">{{ part.char }}</span></p>
        <p v-else-if="current.reading && current.reading !== current.text" class="reading" lang="ja">{{ current.reading }}</p>
        <p class="target" :class="sizeClass(current.text)" lang="ja">{{ current.text }} <SpeakButton :text="dictationSpeech(current)" /></p>
        <p class="meaning">{{ current.meaning || '（还没有中文意思）' }}</p>
        <p v-if="tip" class="notice">{{ tip }}</p>
        <div v-if="current.example" class="example"><p lang="ja"><MarkedText :sentence="current.example" :word="current.text" /> <SpeakButton :text="current.example" label="朗读例句" /></p><p v-if="current.exampleMeaning" class="muted">{{ current.exampleMeaning }}</p></div>
        <div class="ratings" :class="{ two: !correct }">
          <button v-if="correct" ref="nextButton" type="button" class="primary next" @click="next(true)">下一个</button>
          <template v-else-if="answer.trim()">
            <button type="button" @click="next(true)">其实写对了</button>
            <button ref="nextButton" type="button" class="primary" @click="next(false)">下一个</button>
          </template>
          <template v-else>
            <button type="button" class="rate rate-1" @click="next(false)">写错了</button>
            <button type="button" class="rate rate-3" @click="next(true)">写对了</button>
          </template>
        </div>
      </div>
      <p v-if="soundError" class="notice error" role="alert">{{ soundError }} <button type="button" class="link" @click="skip">跳过这个</button></p>
    </form>
  </template>

  <section v-else-if="phase === 'done'" class="card done">
    <h2>{{ total ? `听写完成：${passed} / ${total} 个一次写对` : '这一轮都跳过了' }}</h2>
    <template v-if="missed.length">
      <p class="muted">这些听错了，学过的已经排进今天的复习：</p>
      <ul class="missed-list">
        <li v-for="entry in missed" :key="entry.id"><RouterLink :to="'/entry/' + entry.id" lang="ja">{{ entry.text }}</RouterLink><span class="muted">{{ entry.meaning }}</span><SpeakButton :text="dictationSpeech(entry)" /></li>
      </ul>
    </template>
    <div class="actions">
      <button v-if="missed.length" type="button" class="primary" @click="start(missed)">再练听错的 {{ missed.length }} 个</button>
      <button type="button" :class="missed.length ? 'ghost' : 'primary'" @click="start()">再来一轮</button>
      <RouterLink class="button ghost" :to="sceneId ? '/scene/' + sceneId : '/review'">{{ sceneId ? '回到场景' : '去复习' }}</RouterLink>
    </div>
  </section>
</template>
