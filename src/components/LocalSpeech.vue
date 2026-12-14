<script setup lang="ts">
import { ref, watch } from 'vue'
import VoiceDiagnostics from './VoiceDiagnostics.vue'
import { useJapanesePlayer } from '../data/japanese-player'

const props = defineProps<{ text: string }>()
const player = useJapanesePlayer()
const rate = ref(1)
const loop = ref(false)
const status = ref('')
const count = ref(0)
const playing = ref(false)
let timer: ReturnType<typeof setTimeout>
let session = 0

function stop() {
  session++
  clearTimeout(timer)
  player.cancel()
  playing.value = false
}

function play() {
  stop()
  const current = session
  status.value = ''
  playing.value = true
  function once() {
    if (current !== session) return
    player.playOnce(props.text, rate.value, {
      onStart: () => { if (current === session) count.value++ },
      onEnd: () => {
        if (current !== session) return
        if (loop.value) timer = setTimeout(once, 500)
        else playing.value = false
      },
      onError: message => {
        if (current !== session) return
        playing.value = false
        status.value = message
      },
    })
  }
  once()
}

watch(() => props.text, () => { stop(); count.value = 0; status.value = '' })
</script>

<template>
  <div class="form-grid">
    <label>日语语音<select :value="player.choice.value" @change="player.choose(($event.target as HTMLSelectElement).value)">
      <option v-for="option in player.options.value" :key="option.value" :value="option.value">{{ option.label }}</option>
    </select></label>
    <label v-if="!player.usesOffline.value">语速<input v-model.number="rate" type="range" min="0.5" max="1.5" step="0.1"> {{ rate.toFixed(1) }} 倍</label>
  </div>
  <label class="check"><input v-model="loop" type="checkbox">循环播放</label>
  <div class="page-actions">
    <button type="button" @click="play">播放日语</button>
    <button v-if="playing" type="button" class="secondary" @click="stop">停止播放</button>
    <p v-if="count" class="muted">已播放 {{ count }} 次</p>
  </div>
  <p v-if="player.choiceWarning.value" class="notice" role="status">{{ player.choiceWarning.value }}</p>
  <p v-if="player.offlineStatus.value" class="muted" role="status">{{ player.offlineStatus.value }}</p>
  <p v-if="status" role="status">{{ status }}</p>
  <VoiceDiagnostics />
</template>
