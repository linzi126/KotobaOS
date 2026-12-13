<script setup lang="ts">
import RubyText from '../components/RubyText.vue'
import VoiceDiagnostics from '../components/VoiceDiagnostics.vue'
import { rubyFor } from '../data/ruby'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { Rating, type Grade } from 'ts-fsrs'
import { db } from '../data/db'
import { commitReview, enrollExisting, getPlan, nextCard, readStudyDraft, readStudyRound, resetStudyRound, resumeStudyCard, saveStudyDraft } from '../data/study'
import { answerHints, compareDictation, gradeDictation } from '../data/dictation'
import { japaneseVoices, missingVoiceHelp, playbackFailedHelp, utteranceLang, voiceLabel } from '../data/speech'
import type { StudyMode } from '../data/study-card'

const router = useRouter()
const mode = ref<StudyMode>('recall')
const minutes = ref(30)
const retention = ref(90)
const newItems = ref(8)
const speed = ref(1)
const loop = ref(false)
const playing = ref(false)
const plays = ref(0)
let playbackId = 0
let replayTimer: ReturnType<typeof setTimeout> | undefined
const voiceName = ref('')
const voices = ref<SpeechSynthesisVoice[]>([])
const task = ref<Awaited<ReturnType<typeof nextCard>>>()
const plan = ref<Awaited<ReturnType<typeof getPlan>>>()
const answer = ref('')
const revealed = ref(false)
const hints = ref(0)
const completed = ref(0)
const busy = ref(false)
const message = ref('')
const audioMessage = ref('')
const gradeOptions = [
  [Rating.Again, '忘记了'], [Rating.Hard, '很困难'], [Rating.Good, '记得'], [Rating.Easy, '很熟练'],
] as const
const dictationCorrect = computed(() => task.value && gradeDictation(answer.value, task.value.item.expression, task.value.item.kana))
const differences = computed(() => task.value && mode.value === 'dictation' && revealed.value && !dictationCorrect.value
  ? compareDictation(answer.value, task.value.item.expression, task.value.item.kana) : undefined)
const diffLabels = { missing: '漏写', extra: '多写', wrong: '写错' }
const gloss = computed(() => task.value?.item.zh || task.value?.item.ja || task.value?.item.en || '')
const synthesis = typeof window.speechSynthesis !== 'undefined' ? window.speechSynthesis : undefined
const hintOptions = computed(() => task.value ? answerHints(task.value.item.kana || task.value.item.expression) : [])

function loadVoices() {
  voices.value = synthesis ? japaneseVoices(synthesis.getVoices()) : []
  if (!voices.value.some(voice => voice.name === voiceName.value)) voiceName.value = voices.value[0]?.name || ''
}

async function load(resume = false) {
  busy.value = true
  audioMessage.value = ''
  stopPlayback()
  plays.value = 0
  try {
    if (resume) completed.value = await readStudyRound(mode.value, minutes.value)
    plan.value = await getPlan(mode.value, minutes.value)
    const draft = resume ? await readStudyDraft(db, mode.value) : undefined
    const resumed = draft ? await resumeStudyCard(draft, mode.value) : undefined
    task.value = completed.value < plan.value.budget
      ? resumed || await nextCard(mode.value, db, new Date(), plan.value.newLimit)
      : undefined
    const saved = resumed && task.value?.card.id === resumed.card.id ? draft : undefined
    answer.value = saved?.answer || ''
    revealed.value = saved?.revealed || false
    hints.value = saved?.hints || 0
  } catch {
    task.value = undefined
    message.value = '读取学习队列失败。'
  } finally { busy.value = false }
}

async function saveSettings() {
  await db.table('settings').put({ id: 'study-preferences', value: { minutes: minutes.value, retention: retention.value, newItems: newItems.value, mode: mode.value } })
}

async function changeMode() {
  message.value = ''
  try { await saveSettings() } catch { message.value = '无法保存学习设置。' }
  await load(true)
}

async function persist() {
  if (!task.value) return
  try {
    await saveStudyDraft({ cardId: task.value.card.id, cardUpdatedAt: task.value.card.updatedAt, answer: answer.value, revealed: revealed.value, hints: hints.value }, db, mode.value)
  } catch { message.value = '无法保存会话草稿，当前输入仍保留。' }
}

function stopPlayback() {
  playbackId++
  clearTimeout(replayTimer)
  playing.value = false
  synthesis?.cancel()
}

function speak() {
  stopPlayback()
  const player = synthesis
  if (!task.value || !player) {
    audioMessage.value = '当前浏览器不支持语音合成。'
    return
  }
  loadVoices()
  const voice = voices.value.find(entry => entry.name === voiceName.value)
  audioMessage.value = voice ? '' : missingVoiceHelp
  const id = playbackId
  const text = task.value.item.expression
  playing.value = true
  function play() {
    if (id !== playbackId) return
    function fail() {
      if (id !== playbackId) return
      playing.value = false
      audioMessage.value = playbackFailedHelp
    }
    try {
      const utterance = new SpeechSynthesisUtterance(text)
      if (voice) utterance.voice = voice
      utterance.lang = utteranceLang(voice)
      utterance.rate = speed.value
      utterance.onstart = () => { if (id === playbackId) plays.value++ }
      utterance.onend = () => {
        if (id !== playbackId) return
        if (loop.value && !revealed.value) replayTimer = setTimeout(play, 600)
        else playing.value = false
      }
      utterance.onerror = fail
      player?.speak(utterance)
    } catch { fail() }
  }
  play()
}

async function revealAnswer() {
  stopPlayback()
  revealed.value = true
  await persist()
}

async function restart() {
  if (busy.value) return
  busy.value = true
  try {
    await resetStudyRound(mode.value, minutes.value)
    message.value = ''
    await load(true)
  } catch { message.value = '无法开始新一轮。' }
  finally { busy.value = false }
}

async function pause() {
  await persist()
  await router.push('/')
}

async function grade(rating: Grade) {
  if (!task.value || !revealed.value || busy.value) return
  busy.value = true
  message.value = ''
  try {
    const result = await commitReview(task.value.card, { rating, response: answer.value, hints: hints.value, retention: retention.value / 100, minutes: minutes.value })
    completed.value = result.completed ?? completed.value + 1
    message.value = '已保存复习。下次到期：' + new Date(result.due).toLocaleString()
    await load()
  } catch (error) {
    message.value = error instanceof Error ? error.message : '保存复习失败。'
  } finally { busy.value = false }
}

async function enroll() {
  if (busy.value) return
  busy.value = true
  try {
    const count = await enrollExisting()
    message.value = '新增 ' + count + ' 张学习卡。'
    await load(true)
  } catch { message.value = '无法为已有知识生成学习卡。' }
  finally { busy.value = false }
}

onMounted(async () => {
  loadVoices()
  synthesis?.addEventListener('voiceschanged', loadVoices)
  try {
    const prefs = (await db.table('settings').get('study-preferences'))?.value
    if (Number.isInteger(prefs?.minutes) && prefs.minutes >= 1 && prefs.minutes <= 90) minutes.value = prefs.minutes
    if (Number.isInteger(prefs?.retention) && prefs.retention >= 70 && prefs.retention <= 97) retention.value = prefs.retention
    if (Number.isInteger(prefs?.newItems) && prefs.newItems >= 0 && prefs.newItems <= 50) newItems.value = prefs.newItems
    if (prefs?.mode === 'recall' || prefs?.mode === 'dictation') mode.value = prefs.mode
    await load(true)
  } catch { message.value = '读取学习设置失败。' }
})
onUnmounted(() => {
  synthesis?.removeEventListener('voiceschanged', loadVoices)
  stopPlayback()
})
</script>

<template>
  <div class="page-heading"><h1>学习中心</h1><div class="page-actions"><RouterLink to="/practice">专项练习</RouterLink><RouterLink to="/dictation">听写中心</RouterLink><RouterLink to="/mistakes">查看错题</RouterLink></div></div>
  <section class="panel">
    <h2>今日学习计划</h2>
    <div class="form-grid">
      <label>训练模式<select aria-label="训练模式" v-model="mode" :disabled="busy" @change="changeMode"><option value="recall">主动回忆</option><option value="dictation">日语听写</option></select></label>
      <label>可用时间（分钟）<input v-model.number="minutes" type="number" min="1" max="90" list="study-durations" :disabled="busy" @change="minutes = Number.isInteger(minutes) && minutes >= 1 && minutes <= 90 ? minutes : 30; changeMode()"></label>
      <datalist id="study-durations"><option value="5"></option><option value="15"></option><option value="30"></option></datalist>
      <label>每日新知识目标<input v-model.number="newItems" type="number" min="0" max="50" :disabled="busy"
        @change="newItems = Number.isInteger(newItems) && newItems >= 0 && newItems <= 50 ? newItems : 8; changeMode()"></label>
      <label>目标保持率 (%)<input v-model.number="retention" type="number" min="70" max="97" :disabled="busy" @change="retention = Number.isInteger(retention) && retention >= 70 && retention <= 97 ? retention : 90; changeMode()"></label>
    </div>
    <p v-if="plan" class="muted">此模式到期 {{ plan.due }} 张 · 今日已复习 {{ plan.today }} 次 · 本次完成 {{ completed }} / {{ plan.budget }} 张 · 每日新知识上限 {{ plan.newLimit }} 条</p>
    <p v-if="plan && plan.accuracy !== null" class="muted">近期客观题正确率 {{ Math.round(plan.accuracy * 100) }}%</p>
  </section>
  <p v-if="message" class="notice" role="status">{{ message }}</p>
  <button v-if="plan" type="button" class="secondary workflow" :disabled="busy" @click="pause">暂停并返回</button>
  <section v-if="task" class="panel workflow">
    <template v-if="mode === 'dictation'">
      <h2>听写</h2>
      <div class="form-grid">
        <label>日语语音<select v-model="voiceName" :disabled="!voices.length"><option v-if="!voices.length" value="">系统默认日语（未检测到日语语音）</option><option v-for="voice in voices" :key="voice.voiceURI" :value="voice.name">{{ voiceLabel(voice) }}</option></select></label>
        <label>语速（倍）<input v-model.number="speed" type="range" min="0.5" max="1.5" step="0.05">{{ speed }}</label>
      </div>
      <label v-if="!revealed" class="check"><input v-model="loop" type="checkbox"> 循环播放</label>
      <button class="secondary" type="button" @click="playing ? stopPlayback() : speak()">{{ playing ? '停止播放' : '播放日语' }}</button>
      <p class="muted">本题已播放 {{ plays }} 次</p>
      <p v-if="audioMessage" role="status">{{ audioMessage }}</p>
      <VoiceDiagnostics />
    </template>
    <template v-else>
      <h2>主动回忆</h2>
      <p v-if="gloss">{{ gloss }}</p>
      <p v-else lang="ja">{{ task.item.expression }}</p>
    </template>
    <label for="study-answer">{{ mode === 'dictation' ? '输入听到的日文' : '尝试回忆答案（可选）' }}</label>
    <textarea id="study-answer" v-model="answer" rows="2" :disabled="revealed || busy" @input="persist"></textarea>
    <template v-if="!revealed">
      <div v-if="mode === 'dictation' || gloss">
        <button v-if="hints < hintOptions.length" class="secondary" type="button" :disabled="busy" @click="hints++; persist()">显示{{ hints ? '下一条' : '' }}提示</button>
        <ul v-if="hints" aria-label="已显示提示" aria-live="polite">
          <li v-for="hint in hintOptions.slice(0, hints)" :key="hint">{{ hint }}</li>
        </ul>
      </div>
      <button type="button" :disabled="busy || (mode === 'dictation' && !answer.trim())" @click="revealAnswer">核对答案</button>
    </template>
    <template v-else>
      <p v-if="mode === 'dictation'" role="status">{{ dictationCorrect ? '听写正确。' : '有差异。本次按忘记处理，并记录错题。' }}</p>
      <ul v-if="differences" class="dictation-differences" aria-label="逐字差异">
        <li v-for="(diff, index) in differences.filter(part => part.kind !== 'same')" :key="index">
          <template v-if="diff.kind !== 'same'">
            {{ diffLabels[diff.kind] }} <span v-if="diff.actual" lang="ja">{{ diff.actual }}</span><span v-if="diff.actual && diff.expected"> → </span><span v-if="diff.expected" lang="ja">{{ diff.expected }}</span>
          </template>
        </li>
      </ul>
      <p><strong><RubyText :text="task.item.expression" :parts="rubyFor(task.item, task.item.expression)" :stage="task.item.stage" /></strong></p>
      <p>{{ gloss || task.item.restrictions.join(' · ') || '释义待补充，可按自己的上下文回忆用法。' }}</p>
      <div v-if="mode === 'dictation' && !dictationCorrect">
        <button type="button" :disabled="busy" @click="grade(Rating.Again)">记录错题</button>
      </div>
      <div v-else>
        <button v-for="[rating, label] in gradeOptions" :key="rating" type="button" class="secondary" :disabled="busy" @click="grade(rating)">{{ label }}</button>
      </div>
    </template>
  </section>
  <section v-else-if="!busy" class="panel workflow">
    <p>{{ plan && completed >= plan.budget ? '已完成本次学习计划。' : '当前没有可学习的卡片。到期时间、每日新知识上限和关联卡片间隔会影响队列。' }}</p>
    <button v-if="plan && completed >= plan.budget" class="secondary" type="button" @click="restart">开始下一轮</button>
    <button v-else class="secondary" type="button" @click="enroll">为已有知识生成缺少的卡片</button>
    <RouterLink to="/library">查看知识库</RouterLink>
  </section>
</template>
