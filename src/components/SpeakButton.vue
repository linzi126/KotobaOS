<script setup lang="ts">
import { onUnmounted, ref } from 'vue'
import AppIcon from './AppIcon.vue'
import { speak, speechRun, stopSpeaking } from '../data/speech'
import { preferences } from '../data/settings'

const props = defineProps<{ text: string; label?: string }>()
const playing = ref(false)
const error = ref('')

let mine: number | undefined
async function play() {
  error.value = ''
  playing.value = true
  const speaking = speak(props.text, preferences.speech, preferences.speechRate)
  mine = speechRun()
  try { await speaking }
  catch (cause) { error.value = cause instanceof Error ? cause.message : '朗读失败。' }
  finally { playing.value = false }
}
// 只停自己放的：换到下一个词时，按钮消失不能把刚开始的朗读停掉。
onUnmounted(() => { if (mine === speechRun()) stopSpeaking() })
defineExpose({ play })
</script>

<template>
  <span v-if="preferences.speech !== 'off'" class="speak">
    <button type="button" class="icon-button" :aria-label="label ?? '朗读'" :title="label ?? '朗读'" :disabled="playing" @click.stop="play">
      <AppIcon :name="playing ? 'speaking' : 'speaker'" />
    </button>
    <span v-if="error" class="speak-error" role="alert">{{ error }}</span>
  </span>
</template>
