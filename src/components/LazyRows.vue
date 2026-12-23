<script lang="ts">
// 看过的高度记下来：离开再回来时位置不变。
const heights = new Map<string, number>()
let rowHeight = 84
</script>

<script setup lang="ts">
import { nextTick, onMounted, onUnmounted, ref } from 'vue'
import type { Entry } from '../data/schema'
import EntryRow from './EntryRow.vue'

// 词库可能有几千条，只画屏幕附近的，其余先留出位置。
const props = defineProps<{ entries: Entry[]; eager?: boolean }>()
const box = ref<HTMLElement>()
const near = ref(props.eager || !('IntersectionObserver' in window))
const key = () => props.entries[0]!.id + '/' + props.entries.length
const reserved = ref(heights.get(key()) ?? props.entries.length * rowHeight)

let observer: IntersectionObserver | undefined
async function show(value: boolean) {
  const element = box.value
  if (!element || value === near.value) return
  const old = element.getBoundingClientRect()
  if (!value) reserved.value = old.height
  near.value = value
  await nextTick()
  const height = element.getBoundingClientRect().height
  if (value) {
    heights.set(key(), height)
    rowHeight = height / props.entries.length
  }
  // 上方的高度和预留的不同时补上差值，正在看的内容不跳动。
  if (old.top < 0 && height !== old.height) window.scrollBy({ top: height - old.height, behavior: 'instant' })
}
onMounted(() => {
  if (near.value) return
  observer = new IntersectionObserver(items => void show(items.at(-1)!.isIntersecting), { rootMargin: '500px 0px' })
  observer.observe(box.value!)
})
onUnmounted(() => observer?.disconnect())
</script>

<template>
  <ul ref="box" class="entry-list" :style="near ? undefined : { height: reserved + 'px' }">
    <template v-if="near"><EntryRow v-for="entry in entries" :key="entry.id" :entry="entry" show-scenes /></template>
  </ul>
</template>
