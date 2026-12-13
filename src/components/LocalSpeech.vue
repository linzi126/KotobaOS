<script setup lang="ts">
import { onMounted, onScopeDispose, ref, watch } from 'vue'

const props = defineProps<{ text: string }>()
const synthesis = window.speechSynthesis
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
  voices.value = synthesis?.getVoices().filter(voice => voice.localService && /^ja(?:-|$)/i.test(voice.lang)) || []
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
  const voice = voices.value.find(value => value.voiceURI === voiceId.value)
  if (!voice || !synthesis || typeof SpeechSynthesisUtterance === 'undefined') {
    status.value = '浏览器没有可用的本地日语语音。'
    return
  }
  const current = generation
  status.value = ''
  function speak() {
    if (current !== generation || !voice) return
    const utterance = new SpeechSynthesisUtterance(props.text)
    utterance.voice = voice
    utterance.lang = voice.lang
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
      status.value = '日语播放失败，请重试。'
    }
    playing.value = true
    try { synthesis.speak(utterance) }
    catch {
      playing.value = false
      status.value = '日语播放失败，请重试。'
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
      <option v-if="!voices.length" value="">未检测到本地日语语音</option>
      <option v-for="voice in voices" :key="voice.voiceURI" :value="voice.voiceURI">{{ voice.name }}</option>
    </select></label>
    <label>语速<input v-model.number="rate" type="range" min="0.5" max="1.5" step="0.1"> {{ rate.toFixed(1) }} 倍</label>
  </div>
  <label class="check"><input v-model="loop" type="checkbox">循环播放</label>
  <div class="page-actions">
    <button type="button" @click="play">播放日语</button>
    <button v-if="playing" type="button" class="secondary" @click="stop">停止播放</button>
    <p v-if="count" class="muted">已播放 {{ count }} 次</p>
  </div>
  <p v-if="status" role="alert">{{ status }}</p>
</template>
