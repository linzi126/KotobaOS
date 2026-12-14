<script setup lang="ts">
import RubyText from '../components/RubyText.vue'
import InterfaceIcon from '../components/InterfaceIcon.vue'
import VoiceDiagnostics from '../components/VoiceDiagnostics.vue'
import { rubyFor } from '../data/ruby'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { Rating, type Grade } from 'ts-fsrs'
import { db } from '../data/db'
import { commitReview, enrollExisting, getPlan, nextCard, readStudyDraft, readStudyRound, resetStudyRound, resumeStudyCard, saveStudyDraft } from '../data/study'
import { answerHints, compareDictation, gradeDictation } from '../data/dictation'
import { useJapanesePlayer } from '../data/japanese-player'
import { reviewDate, type StudyMode } from '../data/study-card'

const router = useRouter()
const props = defineProps<{ listening?: boolean }>()
const mode: StudyMode = props.listening ? 'dictation' : 'recall'
const minutes = ref(30)
const retention = ref(90)
const newItems = ref(8)
const speed = ref(1)
const loop = ref(false)
const playing = ref(false)
const plays = ref(0)
let playbackId = 0
let replayTimer: ReturnType<typeof setTimeout> | undefined
const player = useJapanesePlayer()
const task = ref<Awaited<ReturnType<typeof nextCard>>>()
const plan = ref<Awaited<ReturnType<typeof getPlan>>>()
const answer = ref('')
const revealed = ref(false)
const hints = ref(0)
const completed = ref(0)
const busy = ref(false)
const message = ref('')
const audioMessage = ref('')
const savedDictation = ref('')
const practiceOpen = ref(false)
const practiceAnswer = ref('')
const practiceChecked = ref(false)
const dictationCorrect = computed(() => task.value && gradeDictation(answer.value, task.value.item.expression, task.value.item.kana))
const differences = computed(() => task.value && props.listening && revealed.value && !dictationCorrect.value && answer.value.trim()
  ? compareDictation(answer.value, task.value.item.expression, task.value.item.kana) : undefined)
const practiceCorrect = computed(() => task.value && gradeDictation(practiceAnswer.value, task.value.item.expression, task.value.item.kana))
const diffLabels = { missing: '漏写', extra: '多写', wrong: '写错' }
const gloss = computed(() => task.value?.item.zh || task.value?.item.ja || task.value?.item.en || '')
const hintOptions = computed(() => task.value ? answerHints(task.value.item.kana || task.value.item.expression) : [])
const listeningPrompt = computed(() => {
  if (task.value?.item.kind === 'context') return '这题是一段日语原文。听完后，写下整段内容。'
  return task.value?.item.kind === 'word'
    ? '先听日语单词，再写下你听到的词。可以输入汉字或假名。'
    : '先听一条日语表达，再写下听到的内容。可以输入汉字或假名。'
})

async function load(resume = false) {
  busy.value = true
  audioMessage.value = ''
  stopPlayback()
  plays.value = 0
  savedDictation.value = ''
  practiceOpen.value = practiceChecked.value = false
  practiceAnswer.value = ''
  try {
    if (resume) completed.value = await readStudyRound(mode, minutes.value)
    plan.value = await getPlan(mode, minutes.value)
    const draft = resume ? await readStudyDraft(db, mode) : undefined
    const resumed = draft ? await resumeStudyCard(draft, mode) : undefined
    task.value = completed.value < plan.value.budget
      ? resumed || await nextCard(mode, db, new Date(), plan.value.newLimit)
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
  await db.table('settings').put({ id: 'study-preferences', value: { minutes: minutes.value, retention: retention.value, newItems: newItems.value } })
}

async function applySettings() {
  if (busy.value) return
  busy.value = true
  message.value = ''
  try { await saveSettings() } catch { message.value = '无法保存学习设置。' }
  await load(true)
}

async function persist() {
  if (!task.value) return
  try {
    await saveStudyDraft({ cardId: task.value.card.id, cardUpdatedAt: task.value.card.updatedAt, answer: answer.value, revealed: revealed.value, hints: hints.value }, db, mode)
  } catch { message.value = '无法保存会话草稿，当前输入仍保留。' }
}

function stopPlayback() {
  playbackId++
  clearTimeout(replayTimer)
  playing.value = false
  player.cancel()
}

function speak(rate = speed.value) {
  stopPlayback()
  if (!task.value) return
  audioMessage.value = ''
  const id = playbackId
  const text = task.value.item.expression
  playing.value = true
  function play() {
    if (id !== playbackId) return
    player.playOnce(text, rate, {
      onStart: () => { if (id === playbackId) plays.value++ },
      onEnd: () => {
        if (id !== playbackId) return
        if (loop.value && !revealed.value) replayTimer = setTimeout(play, 600)
        else playing.value = false
      },
      onError: messageText => {
        if (id !== playbackId) return
        playing.value = false
        audioMessage.value = messageText
      },
    })
  }
  play()
}

async function revealAnswer(skip = false) {
  if (busy.value || revealed.value || (props.listening && (skip ? !plays.value : !answer.value.trim()))) return
  stopPlayback()
  if (skip) answer.value = ''
  revealed.value = true
  await persist()
  if (props.listening) await grade(dictationCorrect.value ? (hints.value ? Rating.Hard : Rating.Good) : Rating.Again)
}

function retryDictation() {
  practiceOpen.value = true
  practiceChecked.value = false
  practiceAnswer.value = ''
  speak()
}

async function restart() {
  if (busy.value) return
  busy.value = true
  try {
    await resetStudyRound(mode, minutes.value)
    message.value = ''
    await load(true)
  } catch { message.value = '无法开始新一轮。' }
  finally { busy.value = false }
}

async function pause() {
  if (!savedDictation.value) await persist()
  await router.push('/')
}

async function grade(rating: Grade) {
  if (!task.value || !revealed.value || busy.value || savedDictation.value) return
  busy.value = true
  message.value = ''
  try {
    const result = await commitReview(task.value.card, { rating, response: answer.value, hints: hints.value, retention: retention.value / 100, minutes: minutes.value })
    completed.value = result.completed ?? completed.value + 1
    if (props.listening) savedDictation.value = result.due
    else {
      message.value = '已保存复习。下次复习 ' + reviewDate(result.due)
      await load()
    }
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
  try {
    const prefs = (await db.table('settings').get('study-preferences'))?.value
    if (Number.isInteger(prefs?.minutes) && prefs.minutes >= 1 && prefs.minutes <= 90) minutes.value = prefs.minutes
    if (Number.isInteger(prefs?.retention) && prefs.retention >= 70 && prefs.retention <= 97) retention.value = prefs.retention
    if (Number.isInteger(prefs?.newItems) && prefs.newItems >= 0 && prefs.newItems <= 50) newItems.value = prefs.newItems
    await load(true)
  } catch { message.value = '读取学习设置失败。' }
})
onUnmounted(() => {
  stopPlayback()
})
</script>

<template>
  <div class="study-shell">
    <header class="page-heading study-heading">
      <h1>{{ listening ? '单词听写' : '今日复习' }}</h1>
      <div class="study-tabs" aria-label="学习方式">
        <RouterLink to="/study">记忆复习</RouterLink>
        <RouterLink to="/dictation">单词听写</RouterLink>
      </div>
    </header>

    <p v-if="message" class="notice" role="status">{{ message }}</p>
    <section v-if="task" class="panel study-card" :aria-busy="busy">
      <header class="study-card-head">
        <h2>{{ listening ? '听词写词' : '主动回忆' }}</h2>
        <p class="muted">本轮已完成 {{ completed }} 词</p>
      </header>

      <template v-if="listening">
        <p v-if="!revealed" class="study-instruction">{{ listeningPrompt }}</p>
        <div class="study-audio">
          <div class="page-actions">
            <button type="button" class="play-word" :disabled="busy" @click="playing ? stopPlayback() : speak()">
              <InterfaceIcon :name="playing ? 'close' : 'play'" />
              {{ playing ? '停止播放' : '播放日语' }}
            </button>
            <button v-if="!player.usesOffline.value && !revealed" type="button" class="secondary" :disabled="busy" @click="speak(.7)">慢速播放</button>
          </div>
          <p v-if="plays" class="muted">本题已播放 {{ plays }} 次</p>
          <p v-if="player.choiceWarning.value" class="notice" role="status">{{ player.choiceWarning.value }}</p>
          <p v-if="player.offlineStatus.value" class="muted" role="status">{{ player.offlineStatus.value }}</p>
          <p v-if="audioMessage" class="notice" role="alert">{{ audioMessage }}</p>
          <details class="study-options">
            <summary>语音设置与帮助</summary>
            <div class="form-grid">
              <label>日语语音<select :value="player.choice.value" @change="stopPlayback(); player.choose(($event.target as HTMLSelectElement).value)">
                <option v-for="option in player.options.value" :key="option.value" :value="option.value">{{ option.label }}</option>
              </select></label>
              <label v-if="!player.usesOffline.value">语速（倍）<input v-model.number="speed" type="range" min="0.5" max="1.5" step="0.05">{{ speed }}</label>
            </div>
            <label v-if="!revealed" class="check"><input v-model="loop" type="checkbox"> 循环播放</label>
            <VoiceDiagnostics />
          </details>
        </div>
        <form v-if="!revealed" class="study-answer" @submit.prevent="answer.trim() && revealAnswer()">
          <label for="study-answer">输入听到的日文</label>
          <textarea id="study-answer" v-model="answer" lang="ja" rows="2" spellcheck="false" :disabled="busy" @input="persist"></textarea>
          <div class="page-actions">
            <button type="submit" :disabled="busy || !answer.trim()">核对答案</button>
            <button v-if="plays" class="secondary" type="button" :disabled="busy" @click="revealAnswer(true)">没听出来</button>
            <button v-if="hints < hintOptions.length" class="secondary" type="button" :disabled="busy" @click="hints++; persist()">显示{{ hints ? '下一条' : '' }}提示</button>
          </div>
          <ul v-if="hints" aria-label="已显示提示" aria-live="polite">
            <li v-for="hint in hintOptions.slice(0, hints)" :key="hint">{{ hint }}</li>
          </ul>
        </form>
      </template>
      <template v-else-if="!revealed">
        <p class="study-instruction">{{ gloss ? '看到释义，先在心里想出日语。' : '看到日语，先回想它的读音和意思。' }}</p>
        <p class="study-prompt" :lang="gloss ? undefined : 'ja'">{{ gloss || task.item.expression }}</p>
        <button type="button" :disabled="busy" @click="revealAnswer()">显示答案</button>
      </template>

      <template v-if="revealed">
        <div class="study-result">
          <p v-if="listening" role="status">{{ dictationCorrect ? '听写正确。' : '这词还需要练习。' }}</p>
          <p class="study-word"><RubyText :text="task.item.expression" :parts="rubyFor(task.item, task.item.expression)" :stage="task.item.stage" /></p>
          <p v-if="task.item.kana && task.item.kana !== task.item.expression" lang="ja">{{ task.item.kana }}</p>
          <p>{{ gloss || task.item.restrictions.join(' · ') || '释义待补充' }}</p>
          <ul v-if="differences" class="dictation-differences" aria-label="逐字差异">
            <li v-for="(diff, index) in differences.filter(part => part.kind !== 'same')" :key="index">
              <template v-if="diff.kind !== 'same'">
                {{ diffLabels[diff.kind] }} <span v-if="diff.actual" lang="ja">{{ diff.actual }}</span><span v-if="diff.actual && diff.expected"> → </span><span v-if="diff.expected" lang="ja">{{ diff.expected }}</span>
              </template>
            </li>
          </ul>
        </div>

        <template v-if="listening">
          <p v-if="savedDictation" class="muted">已保存{{ dictationCorrect ? '' : '错题' }}。下次听写 {{ reviewDate(savedDictation) }}</p>
          <div class="page-actions">
            <button v-if="savedDictation" type="button" @click="load()">下一词</button>
            <button v-else type="button" :disabled="busy" @click="grade(dictationCorrect ? (hints ? Rating.Hard : Rating.Good) : Rating.Again)">保存听写结果</button>
            <button v-if="savedDictation && !dictationCorrect && !practiceOpen" class="secondary" type="button" @click="retryDictation">再听一次，重写这个词</button>
          </div>
          <form v-if="practiceOpen" class="study-answer practice-retry" @submit.prevent="practiceChecked = true">
            <label for="practice-answer">重写一遍</label>
            <input id="practice-answer" v-model="practiceAnswer" lang="ja" spellcheck="false" @input="practiceChecked = false">
            <button class="secondary" type="submit" :disabled="!practiceAnswer.trim()">检查重写</button>
            <p v-if="practiceChecked" role="status">{{ practiceCorrect ? '这次写对了。' : '可以再听一遍，再试试。' }} 首次作答仍用于复习安排。</p>
          </form>
        </template>

        <template v-else>
          <p class="muted">在看到答案前，你想起来了吗？</p>
          <div class="page-actions">
            <button type="button" class="secondary" :disabled="busy" @click="grade(Rating.Again)">没想起来</button>
            <button type="button" :disabled="busy" @click="grade(Rating.Good)">想起来了</button>
          </div>
          <details class="study-options">
            <summary>更多反馈</summary>
            <div class="page-actions">
              <button type="button" class="secondary" :disabled="busy" @click="grade(Rating.Hard)">很困难</button>
              <button type="button" class="secondary" :disabled="busy" @click="grade(Rating.Easy)">很熟练</button>
            </div>
          </details>
        </template>
      </template>
    </section>

    <p v-else-if="busy" role="status">正在读取学习队列…</p>
    <section v-else class="panel study-card">
      <h2>{{ plan && completed >= plan.budget ? '本轮练完了' : '当前没有待练的词' }}</h2>
      <p v-if="plan && completed >= plan.budget">本轮完成 {{ completed }} 词，可以休息一下。</p>
      <p v-else-if="plan?.due">刚练过的词会和其他练习错开。今日新词达到上限时，可以改天继续。</p>
      <p v-else>新收录的词会进入学习队列。到期或需要重学的词会再次出现。</p>
      <div class="page-actions">
        <RouterLink class="action-link" to="/">返回首页</RouterLink>
        <button v-if="plan && completed >= plan.budget" class="secondary" type="button" @click="restart">继续下一轮</button>
        <RouterLink v-else to="/library">查看知识库</RouterLink>
      </div>
    </section>

    <div class="study-footer">
      <button v-if="task" type="button" class="secondary" :disabled="busy" @click="pause">暂停并返回</button>
      <RouterLink v-if="listening" to="/mistakes">查看错题</RouterLink>
      <RouterLink v-if="listening" to="/dictation/modes">进阶听写</RouterLink>
    </div>
    <details class="panel study-options">
      <summary>学习设置</summary>
      <form @submit.prevent="applySettings">
        <div class="form-grid">
          <label>可用时间（分钟）<input v-model.number="minutes" type="number" min="1" max="90" required :disabled="busy"></label>
          <label>每日新词上限<input v-model.number="newItems" type="number" min="0" max="50" required :disabled="busy"></label>
          <label>目标保持率 (%)<input v-model.number="retention" type="number" min="70" max="97" required :disabled="busy"></label>
        </div>
        <button type="submit" class="secondary" :disabled="busy">保存设置</button>
      </form>
      <p v-if="plan" class="muted">到期 {{ plan.reviewDue }} · 新词 {{ plan.fresh }} · 本轮 {{ completed }} / {{ plan.budget }}</p>
      <button v-if="!task" class="secondary" type="button" :disabled="busy" @click="enroll">补生成学习卡</button>
    </details>
  </div>
</template>
