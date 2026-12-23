<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue'
import { kanaAt, kanaRows } from '../data/kana-index'

// 单击跳到这一行的开头；按住上下滑动时按每个假名细分，旁边的大字显示现在的位置。
const props = defineProps<{ available: string[]; current?: string }>()
const emit = defineEmits<{ jump: [kana: string] }>()

const bar = ref<HTMLElement>()
const bubble = ref<{ kana: string; top: number }>()
const rowOf = (kana?: string) => kanaRows.find(row => kana && row.kana.includes(kana))?.label
const active = computed(() => rowOf(bubble.value?.kana ?? props.current))
const filled = computed(() => new Set(props.available.map(rowOf)))

let start: number | undefined
let sliding = false
let touchedAt = 0
let timer: ReturnType<typeof setTimeout> | undefined
function go(y: number, fine: boolean) {
  const box = bar.value!.getBoundingClientRect()
  const kana = kanaAt((y - box.top) / box.height, props.available, fine)
  if (!kana) return
  const changed = kana !== bubble.value?.kana
  bubble.value = { kana, top: Math.min(Math.max(y - box.top, 0), box.height) }
  if (changed) emit('jump', kana)
}
function down(event: PointerEvent) {
  if (event.button) return
  clearTimeout(timer)
  bar.value!.setPointerCapture(event.pointerId)
  start = event.clientY
  sliding = false
  bubble.value = undefined
  go(event.clientY, false)
}
function move(event: PointerEvent) {
  if (start === undefined) return
  sliding ||= Math.abs(event.clientY - start) > 6
  if (sliding) go(event.clientY, true)
}
function up() {
  if (start === undefined) return
  start = undefined
  touchedAt = Date.now()
  timer = setTimeout(() => { bubble.value = undefined }, 500)
}
/** 键盘和读屏软件没有触摸位置，直接跳到按下的那一行。 */
function press(index: number) {
  if (Date.now() - touchedAt < 600) return
  const kana = kanaAt((index + 0.5) / kanaRows.length, props.available)
  if (kana) emit('jump', kana)
}
onUnmounted(() => clearTimeout(timer))
</script>

<template>
  <nav ref="bar" class="kana-index" aria-label="五十音索引" @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up" @contextmenu.prevent>
    <button v-for="(row, index) in kanaRows" :key="row.label" type="button" lang="ja" :class="{ on: active === row.label, none: !filled.has(row.label) }"
      :aria-label="row.label === '#' ? '跳到其他' : `跳到${row.label}行`" :aria-current="active === row.label ? 'true' : undefined" @click="press(index)">{{ row.label }}</button>
    <span v-if="bubble" class="kana-bubble" lang="ja" aria-hidden="true" :style="{ top: bubble.top + 'px' }">{{ bubble.kana }}</span>
  </nav>
</template>
