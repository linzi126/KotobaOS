<script setup lang="ts">
import { computed } from 'vue'
import { sceneMark } from '../data/scenes'

const props = defineProps<{ icon: string; name: string; group?: string; size?: 'sm' | 'lg' }>()
// 同一组场景用同一种颜色，不看标题也分得出生活、职场和媒体。
const tones: Record<string, string> = { 生活: 'blue', 职场: 'coral', 媒体: 'amber' }
const tone = computed(() => props.group === undefined ? 'blue' : tones[props.group] ?? 'green')
</script>

<template>
  <span class="scene-mark" :class="[size, 'tone-' + tone]" lang="ja" aria-hidden="true">{{ sceneMark(icon, name) }}</span>
</template>
