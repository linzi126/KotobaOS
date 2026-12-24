<script setup lang="ts">
import WordPicture from '../components/WordPicture.vue'
import { sizeClass } from '../text-size'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import SpeakButton from '../components/SpeakButton.vue'
import { dictationSpeech } from '../data/dictation'
import { findPlace, gaps, getListenList, listenOptions as options, savePlace, shuffled } from '../data/listen'
import { reviewSoon } from '../data/review'
import type { Entry } from '../data/schema'
import { preferences, savePreferences } from '../data/settings'
import { speak, stopSpeaking } from '../data/speech'
import { entries, loaded } from '../store'

// 一张卡：念日语 → 停一会儿回想 → 显示中文（可以念出来）→ 再念一遍 → 下一张。
const { key } = getListenList()
const source = ref<string[]>([])
const queue = ref<string[]>([])
const index = ref(0)
const byId = computed(() => new Map(entries.value.map(entry => [entry.id, entry])))
const current = computed(() => byId.value.get(queue.value[index.value] ?? ''))
const playing = ref(false)
const phase = ref<'idle' | 'listen' | 'recall'>('idle')
const peeked = ref(false)
const finished = ref(false)
const resumed = ref(false)
const replay = ref(false)
const error = ref('')
const notice = ref('')
const missed = ref<string[]>([])
const missedEntries = computed(() => missed.value.map(id => byId.value.get(id)).filter((entry): entry is Entry => Boolean(entry)))
const shown = computed(() => !options.recall || peeked.value)

// —— 播放：run 变了就说明用户换了卡或暂停，旧的流程立即停下 ——
let run = 0
let wake: (() => void) | undefined
function interrupt() {
  run++
  wake?.()
  stopSpeaking()
}
function rest(seconds: number) {
  return new Promise<void>(resolve => {
    const timer = setTimeout(done, seconds * 1000)
    function done() { clearTimeout(timer); wake = undefined; resolve() }
    wake = done
  })
}
async function say(text: string, language: 'ja' | 'zh' = 'ja') {
  // 个别手机念完后不通知，等得太久就当作念完了。
  let timer: ReturnType<typeof setTimeout> | undefined
  const limit = new Promise<void>(resolve => { timer = setTimeout(resolve, 8000 + text.length * 600) })
  try { await Promise.race([speak(text, preferences.speech, language === 'ja' ? preferences.speechRate : 1, language), limit]) }
  finally { clearTimeout(timer) }
}
async function sayMeaning(entry: Entry) {
  if (!options.readMeaning || !entry.meaning.trim()) return
  try { await say(entry.meaning, 'zh') } catch {
    options.readMeaning = false
    notice.value = '这台手机念不了中文，先只念日语。'
  }
}

async function play() {
  interrupt()
  const mine = run
  playing.value = true
  finished.value = false
  error.value = ''
  void keepAwake()
  try {
    while (mine === run) {
      const entry = current.value
      if (!entry) { step(1); if (finished.value) return; continue }
      peeked.value = false
      phase.value = 'listen'
      await say(dictationSpeech(entry))
      if (mine !== run) return
      if (options.recall && entry.meaning.trim()) {
        // 停顿时自己点开了意思，就不再等。
        if (!peeked.value) { phase.value = 'recall'; await rest(options.gap) }
        if (mine !== run) return
        peeked.value = true
        phase.value = 'listen'
        await sayMeaning(entry)
        if (mine !== run) return
        await rest(0.6)
        if (mine !== run) return
        await say(dictationSpeech(entry))
        if (mine !== run) return
        await rest(1.2)
      } else {
        await sayMeaning(entry)
        if (mine !== run) return
        await rest(options.gap)
      }
      if (mine !== run) return
      step(1)
      if (finished.value) return
    }
  } catch (cause) {
    if (mine !== run) return
    error.value = cause instanceof Error ? cause.message : '朗读失败。'
    pause()
  }
}
function pause() {
  interrupt()
  playing.value = false
  phase.value = 'idle'
  releaseAwake()
}
function step(offset: number) {
  peeked.value = false
  const next = index.value + offset
  if (next >= queue.value.length) {
    pause()
    finished.value = true
    if (!replay.value) savePlace(key)
    return
  }
  index.value = Math.max(0, next)
}
/** 手动翻卡：在播放就从新的一张接着播，暂停时只念一遍。 */
async function flip(offset: number) {
  resumed.value = false
  interrupt()
  step(offset)
  if (finished.value) return
  if (playing.value) return void play()
  const mine = run
  error.value = ''
  if (current.value) try { await say(dictationSpeech(current.value)) } catch (cause) { if (mine === run) error.value = cause instanceof Error ? cause.message : '朗读失败。' }
}
function peek() {
  if (!options.recall || peeked.value) return
  peeked.value = true
  if (phase.value === 'recall') wake?.()
}
watch([index, queue], () => {
  if (!replay.value && !options.shuffle && !finished.value && queue.value[index.value]) savePlace(key, queue.value[index.value])
})

function begin(ids: string[], at = 0) {
  queue.value = options.shuffle ? shuffled(ids) : [...ids]
  index.value = options.shuffle ? 0 : at
  void play()
}
function restart() {
  resumed.value = false
  replay.value = false
  missed.value = []
  begin(source.value)
}
function replayMissed() {
  const ids = missedEntries.value.map(entry => entry.id)
  replay.value = true
  missed.value = []
  begin(ids)
}
function setShuffle(on: boolean) {
  options.shuffle = on
  const id = queue.value[index.value]
  if (!id) return
  const base = replay.value ? [...queue.value] : source.value
  queue.value = on ? shuffled(base, id) : base
  index.value = on ? 0 : Math.max(0, base.indexOf(id))
}
async function miss() {
  const entry = current.value
  if (!entry || missed.value.includes(entry.id)) return
  missed.value.push(entry.id)
  peek()
  await reviewSoon([entry.id])
}

// —— 朗读时屏幕保持常亮 ——
let lock: { release(): Promise<void> } | undefined
async function keepAwake() {
  if (lock || document.visibilityState !== 'visible') return
  try {
    const next = await navigator.wakeLock?.request('screen')
    if (!playing.value) void next?.release()
    else {
      lock = next
      next?.addEventListener('release', () => { if (lock === next) lock = undefined })
    }
  } catch { /* 不支持或省电模式时照常朗读 */ }
}
function releaseAwake() { void lock?.release().catch(() => undefined); lock = undefined }
const visible = () => { if (playing.value) void keepAwake() }

function onKey(event: KeyboardEvent) {
  if (finished.value || (event.target as HTMLElement).closest('input, select, button, a')) return
  if (event.key === ' ') { event.preventDefault(); if (playing.value) pause(); else void play() }
  if (event.key === 'ArrowRight') void flip(1)
  if (event.key === 'ArrowLeft') void flip(-1)
}
let from: { x: number; y: number } | undefined
const down = (event: PointerEvent) => { from = { x: event.clientX, y: event.clientY } }
function up(event: PointerEvent) {
  if (!from) return
  const x = event.clientX - from.x
  const y = event.clientY - from.y
  from = undefined
  if (Math.abs(x) > 50 && Math.abs(x) > Math.abs(y) * 1.5) void flip(x < 0 ? 1 : -1)
  else if (Math.abs(x) < 10 && Math.abs(y) < 10) peek()
}

let left = false
// 词库读出来以后自动开始（多数时候进来时已经读好了）；列表里已删除的词跳过。
const stop = watch(loaded, async value => {
  if (!value) return
  await nextTick()
  stop()
  if (left) return
  const ids = getListenList().ids.filter(id => byId.value.has(id))
  source.value = ids.length ? ids : entries.value.toSorted((a, b) => b.createdAt.localeCompare(a.createdAt)).map(entry => entry.id)
  if (!source.value.length || preferences.speech === 'off') return
  const at = options.shuffle ? 0 : findPlace(key, source.value)
  resumed.value = at > 0
  begin(source.value, at)
}, { immediate: true })
onMounted(() => {
  window.addEventListener('keydown', onKey)
  document.addEventListener('visibilitychange', visible)
})
onUnmounted(() => {
  left = true
  pause()
  window.removeEventListener('keydown', onKey)
  document.removeEventListener('visibilitychange', visible)
})
async function turnOnSpeech() {
  await savePreferences({ speech: 'auto' })
  restart()
}
</script>

<template>
  <header class="page-head">
    <div>
      <p class="kicker"><RouterLink to="/library">词库</RouterLink></p>
      <h1>连续朗读</h1>
    </div>
    <span v-if="queue.length && !finished" class="muted small">{{ index + 1 }} / {{ queue.length }}</span>
  </header>

  <section v-if="preferences.speech === 'off'" class="card done">
    <h2>连续朗读需要声音</h2>
    <p class="muted">朗读现在是关闭的。</p>
    <div class="actions"><button type="button" class="primary" @click="turnOnSpeech">打开朗读</button></div>
  </section>

  <section v-else-if="loaded && !entries.length" class="card done">
    <h2>词库还是空的</h2>
    <div class="actions"><RouterLink class="button primary" to="/add">收录第一条表达</RouterLink></div>
  </section>

  <section v-else-if="finished" class="card done">
    <h2>听完了 {{ queue.length }} 个</h2>
    <template v-if="missedEntries.length">
      <p class="muted">没记住的 {{ missedEntries.length }} 个，学过的已经排进今天的复习：</p>
      <ul class="missed-list">
        <li v-for="entry in missedEntries" :key="entry.id"><RouterLink :to="'/entry/' + entry.id" lang="ja">{{ entry.text }}</RouterLink><span class="muted">{{ entry.meaning }}</span><SpeakButton :text="dictationSpeech(entry)" /></li>
      </ul>
    </template>
    <div class="actions">
      <button v-if="missedEntries.length" type="button" class="primary" @click="replayMissed">再听没记住的 {{ missedEntries.length }} 个</button>
      <button type="button" :class="missedEntries.length ? 'ghost' : 'primary'" @click="restart">从头再听</button>
      <RouterLink class="button ghost" to="/library">回到词库</RouterLink>
    </div>
  </section>

  <template v-else-if="current">
    <div class="review-progress" aria-hidden="true"><i :style="{ width: index / queue.length * 100 + '%' }"></i></div>
    <p v-if="resumed" class="muted small" role="status">接着上次的地方。<button type="button" class="link" @click="restart">从头开始</button></p>
    <section class="card review-card player" aria-label="单词卡片" @pointerdown="down" @pointerup="up" @pointercancel="from = undefined">
      <WordPicture v-if="shown" :key="current.id" :entry="current" />
      <p class="reading" lang="ja">{{ current.reading !== current.text ? current.reading : '' }}</p>
      <p class="target" :class="sizeClass(current.text)" lang="ja">{{ current.text }}</p>
      <div class="player-meaning">
        <span v-if="shown">{{ current.meaning || '（还没有中文意思）' }}</span>
        <button v-else type="button" class="ghost" @click="peek">{{ phase === 'recall' ? '想一想意思…' : '看中文' }}</button>
      </div>
      <i v-if="phase === 'recall'" :key="current.id" class="player-gap" aria-hidden="true" :style="{ animationDuration: options.gap + 's' }"></i>
    </section>
    <p v-if="error" class="notice error" role="alert">{{ error }} <button type="button" class="link" @click="play">重试</button></p>
    <p v-if="notice" class="notice" role="status">{{ notice }}</p>

    <div class="player-controls">
      <button type="button" class="ghost" aria-label="上一个" :disabled="index === 0" @click="flip(-1)"><AppIcon name="previous" /></button>
      <button type="button" class="primary play" :aria-label="playing ? '暂停' : '播放'" @click="playing ? pause() : play()"><AppIcon :name="playing ? 'pause' : 'play'" /></button>
      <button type="button" class="ghost" aria-label="下一个" @click="flip(1)"><AppIcon name="next" /></button>
    </div>
    <div class="player-options">
      <button type="button" class="ghost small" :disabled="missed.includes(current.id)" @click="miss">{{ missed.includes(current.id) ? '已记下，之后再听' : '没记住' }}</button>
      <div class="segmented" role="radiogroup" aria-label="中文意思">
        <button type="button" role="radio" :aria-checked="options.recall" :class="{ on: options.recall }" @click="options.recall = true">先想再看</button>
        <button type="button" role="radio" :aria-checked="!options.recall" :class="{ on: !options.recall }" @click="options.recall = false">一直显示</button>
      </div>
      <label class="check">停顿 <select v-model.number="options.gap" aria-label="停顿时间"><option v-for="gap in gaps" :key="gap" :value="gap">{{ gap }} 秒</option></select></label>
      <label class="check"><input v-model="options.readMeaning" type="checkbox"> 也念中文</label>
      <label class="check"><input type="checkbox" :checked="options.shuffle" @change="setShuffle(($event.target as HTMLInputElement).checked)"> 打乱顺序</label>
    </div>
  </template>
</template>
