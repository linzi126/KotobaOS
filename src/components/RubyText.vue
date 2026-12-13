<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { RubyPart } from '../data/model'
import { rubyMode } from '../data/ruby'

const props = defineProps<{ text: string; parts: RubyPart[]; stage?: number }>()
const revealed = ref(false)
watch(() => props.text, () => { revealed.value = false })
const available = computed(() => props.parts.some(part => part.reading)
  && props.parts.map(part => part.text).join('') === props.text)
const visible = computed(() => available.value && (rubyMode.value === 'full'
  || (rubyMode.value === 'smart' && (props.stage ?? 0) < 3)
  || (rubyMode.value === 'test' && revealed.value)))
</script>

<template>
  <span lang="ja" class="ruby-text">
    <template v-if="visible">
      <template v-for="(part, index) in parts" :key="index"><ruby v-if="part.reading">{{ part.text }}<rt>{{ part.reading }}</rt></ruby><template v-else>{{ part.text }}</template></template>
    </template>
    <template v-else>{{ text }}</template>
    <button v-if="available && rubyMode === 'test'" type="button" class="secondary ruby-reveal"
      :aria-expanded="revealed" @click="revealed = !revealed">{{ revealed ? '隐藏假名' : '显示假名' }}</button>
  </span>
</template>

<style scoped>
.ruby-text { white-space: pre-wrap; overflow-wrap: anywhere; }
.ruby-reveal { margin-inline-start: .5rem; font-size: .8rem; }
</style>
