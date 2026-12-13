<script setup lang="ts">
import { onMounted, onScopeDispose, ref, watch } from 'vue'
import VoiceDiagnostics from './VoiceDiagnostics.vue'
import { japaneseVoices, missingVoiceHelp, playbackFailedHelp, utteranceLang, voiceLabel } from '../data/speech'

const props = defineProps<{ text: string }>()
const synthesis = typeof window.speechSynthesis !== 'undefined' ? window.speechSynthesis : undefined
const voices = ref<SpeechSynthesisVoice[]>([])
const voiceId = ref('')
const rate = ref(1)
const loop = ref(false)
const status = ref('')
const count = ref(0)
const playing = ref(false)
let generation = 0
let timer: ReturnType<typeof setTimeout>

function loadVoices() {
  voices.value = synthesis ? japaneseVoices(synthesis.getVoices()) : []
  if (!voices.value.some(voice => voice.voiceURI === voiceId.value)) voiceId.value = voices.value[0]?.voiceURI || ''
}

function stop() {
  generation++
  clearTimeout(timer)
  if (playing.value) synthesis?.cancel()
  playing.value = false
}

function play() {
  stop()
  if (!synthesis || typeof SpeechSynthesisUtterance === 'undefined') {
    status.value = '当前浏览器不支持语音合成。'
    return
  }
  const player = synthesis
  loadVoices()
  const voice = voices.value.find(value => value.voiceURI === voiceId.value)
  const current = generation
  status.value = voice ? '' : missingVoiceHelp
  function speak() {
    if (current !== generation) return
    const utterance = new SpeechSynthesisUtterance(props.text)
    if (voice) utterance.voice = voice
    utterance.lang = utteranceLang(voice)
    utterance.rate = rate.value
    utterance.onstart = () => { if (current === generation) count.value++ }
    utterance.onend = () => {
      if (current !== generation) return
      if (loop.value) timer = setTimeout(speak, 500)
      else playing.value = false
    }
    utterance.onerror = () => {
      if (current !== generation) return
      playing.value = false
      status.value = playbackFailedHelp
    }
    playing.value = true
    try { player.speak(utterance) }
    catch {
      playing.value = false
      status.value = playbackFailedHelp
    }
  }
  speak()
}

watch(() => props.text, () => { stop(); count.value = 0; status.value = '' })
onMounted(() => {
  loadVoices()
  synthesis?.addEventListener('voiceschanged', loadVoices)
})
onScopeDispose(() => {
  stop()
  synthesis?.removeEventListener('voiceschanged', loadVoices)
})
</script>

<template>
  <div class="form-grid">
    <label>日语语音<select v-model="voiceId" :disabled="!voices.length">
      <option v-if="!voices.length" value="">系统默认日语（未检测到日语语音）</option>
      <option v-for="voice in voices" :key="voice.voiceURI" :value="voice.voiceURI">{{ voiceLabel(voice) }}</option>
    </select></label>
    <label>语速<input v-model.number="rate" type="range" min="0.5" max="1.5" step="0.1"> {{ rate.toFixed(1) }} 倍</label>
  </div>
  <label class="check"><input v-model="loop" type="checkbox">循环播放</label>
  <div class="page-actions">
    <button type="button" @click="play">播放日语</button>
    <button v-if="playing" type="button" class="secondary" @click="stop">停止播放</button>
    <p v-if="count" class="muted">已播放 {{ count }} 次</p>
  </div>
  <p v-if="status" role="status">{{ status }}</p>
  <VoiceDiagnostics />
</template>
