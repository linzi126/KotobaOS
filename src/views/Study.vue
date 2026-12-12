<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { Rating, type Grade } from 'ts-fsrs'
import { db } from '../data/db'
import { commitReview, enrollExisting, getPlan, gradeDictation, nextCard, readStudyDraft, saveStudyDraft } from '../data/study'
import type { StudyMode } from '../data/study-card'

const mode = ref<StudyMode>('recall')
const minutes = ref(30)
const retention = ref(90)
const speed = ref(1)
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
const gloss = computed(() => task.value?.item.zh || task.value?.item.ja || task.value?.item.en || '')
const synthesis = typeof window.speechSynthesis !== 'undefined' ? window.speechSynthesis : undefined
const hintText = computed(() => hints.value && task.value ? '开头：' + [...(task.value.item.kana || task.value.item.expression)][0] : '')

function loadVoices() {
  voices.value = synthesis?.getVoices().filter(voice => voice.localService && /^ja(?:-|$)/i.test(voice.lang)) || []
  if (!voices.value.some(voice => voice.name === voiceName.value)) voiceName.value = voices.value[0]?.name || ''
}

async function load(resume = false) {
  busy.value = true
  audioMessage.value = ''
  synthesis?.cancel()
  try {
    plan.value = await getPlan(mode.value, minutes.value)
    task.value = completed.value < plan.value.budget ? await nextCard(mode.value, db, new Date(), plan.value.newLimit) : undefined
    const draft = resume ? await readStudyDraft() : undefined
    const saved = draft?.cardId === task.value?.card.id ? draft : undefined
    answer.value = saved?.answer || ''
    revealed.value = saved?.revealed || false
    hints.value = saved?.hints || 0
  } catch {
    task.value = undefined
    message.value = '读取学习队列失败。'
  } finally { busy.value = false }
}

async function saveSettings() {
  await db.table('settings').put({ id: 'study-preferences', value: { minutes: minutes.value, retention: retention.value, mode: mode.value } })
}

async function changeMode() {
  message.value = ''
  completed.value = 0
  try { await saveSettings() } catch { message.value = '无法保存学习设置。' }
  await load(true)
}

async function persist() {
  if (!task.value) return
  try {
    await saveStudyDraft({ cardId: task.value.card.id, answer: answer.value, revealed: revealed.value, hints: hints.value })
  } catch { message.value = '无法保存会话草稿，当前输入仍保留。' }
}

function speak() {
  if (!task.value || !synthesis) {
    audioMessage.value = '当前浏览器不支持语音合成。'
    return
  }
  const voice = voices.value.find(entry => entry.name === voiceName.value)
  if (!voice) {
    audioMessage.value = '没有可用的本地日语语音，请在设备系统中安装日语语音包。'
    return
  }
  synthesis.cancel()
  audioMessage.value = ''
  const utterance = new SpeechSynthesisUtterance(task.value.item.expression)
  utterance.voice = voice
  utterance.lang = voice.lang
  utterance.rate = speed.value
  utterance.onerror = event => {
    if (event.error !== 'interrupted' && event.error !== 'canceled') audioMessage.value = '日语朗读失败，请检查语音包。'
  }
  synthesis.speak(utterance)
}

async function grade(rating: Grade) {
  if (!task.value || !revealed.value || busy.value) return
  busy.value = true
  message.value = ''
  try {
    const result = await commitReview(task.value.card, { rating, response: answer.value, hints: hints.value, retention: retention.value / 100 })
    completed.value++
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
    if ([5, 15, 30].includes(prefs?.minutes)) minutes.value = prefs.minutes
    if (Number.isInteger(prefs?.retention) && prefs.retention >= 70 && prefs.retention <= 97) retention.value = prefs.retention
    if (prefs?.mode === 'recall' || prefs?.mode === 'dictation') mode.value = prefs.mode
    await load(true)
  } catch { message.value = '读取学习设置失败。' }
})
onUnmounted(() => {
  synthesis?.removeEventListener('voiceschanged', loadVoices)
  synthesis?.cancel()
})
</script>

<template>
  <div class="page-heading"><h1>学习中心</h1><RouterLink to="/mistakes">查看错题</RouterLink></div>
  <section class="panel">
    <h2>今日学习计划</h2>
    <div class="form-grid">
      <label>训练模式<select aria-label="训练模式" v-model="mode" :disabled="busy" @change="changeMode"><option value="recall">主动回忆</option><option value="dictation">日语听写</option></select></label>
      <label>可用时间<select v-model.number="minutes" :disabled="busy" @change="changeMode"><option :value="5">5 分钟</option><option :value="15">15 分钟</option><option :value="30">30 分钟</option></select></label>
      <label>目标保持率 (%)<input v-model.number="retention" type="number" min="70" max="97" :disabled="busy" @change="retention = Number.isInteger(retention) && retention >= 70 && retention <= 97 ? retention : 90; changeMode()"></label>
    </div>
    <p v-if="plan" class="muted">此模式到期 {{ plan.due }} 张 · 今日已复习 {{ plan.today }} 次 · 本次完成 {{ completed }} / {{ plan.budget }} 张 · 每日新知识上限 {{ plan.newLimit }} 条</p>
  </section>
  <p v-if="message" class="notice" role="status">{{ message }}</p>
  <section v-if="task" class="panel workflow">
    <template v-if="mode === 'dictation'">
      <h2>听写</h2>
      <div class="form-grid">
        <label>日语语音<select v-model="voiceName" :disabled="!voices.length"><option v-if="!voices.length" value="">未检测到本地日语语音</option><option v-for="voice in voices" :key="voice.voiceURI" :value="voice.name">{{ voice.name }}</option></select></label>
        <label>语速<select v-model.number="speed"><option :value="0.65">慢速</option><option :value="1">正常</option><option :value="1.2">较快</option></select></label>
      </div>
      <button class="secondary" type="button" @click="speak">播放日语</button>
      <p v-if="audioMessage" role="status">{{ audioMessage }}</p>
    </template>
    <template v-else>
      <h2>主动回忆</h2>
      <p v-if="gloss">{{ gloss }}</p>
      <p v-else lang="ja">{{ task.item.expression }}</p>
    </template>
    <label for="study-answer">{{ mode === 'dictation' ? '输入听到的日文' : '尝试回忆答案（可选）' }}</label>
    <textarea id="study-answer" v-model="answer" rows="2" :disabled="revealed || busy" @input="persist"></textarea>
    <template v-if="!revealed">
      <button v-if="mode === 'dictation' || gloss" class="secondary" type="button" :disabled="Boolean(hints)" @click="hints++; persist()">显示首字提示</button>
      <p v-if="hintText" lang="ja">{{ hintText }}</p>
      <button type="button" :disabled="busy || (mode === 'dictation' && !answer.trim())" @click="revealed = true; persist()">核对答案</button>
    </template>
    <template v-else>
      <p v-if="mode === 'dictation'" role="status">{{ dictationCorrect ? '听写正确。' : '有差异。本次按忘记处理，并记录错题。' }}</p>
      <p lang="ja"><strong>{{ task.item.expression }}</strong> {{ task.item.kana }}</p>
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
    <button v-if="plan && completed >= plan.budget" class="secondary" type="button" @click="completed = 0; load()">开始下一轮</button>
    <button v-else class="secondary" type="button" @click="enroll">为已有知识生成缺少的卡片</button>
    <RouterLink to="/library">查看知识库</RouterLink>
  </section>
</template>
