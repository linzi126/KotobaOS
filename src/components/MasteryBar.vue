<script setup lang="ts">
import { computed } from 'vue'
import type { SceneStats } from '../data/scenes'
import { masteryLabels, masteryOrder } from '../data/srs'

const props = defineProps<{ stats: SceneStats }>()
const parts = computed(() => masteryOrder.map(level => ({ level, count: props.stats.counts[level] })).filter(part => part.count))
const summary = computed(() => parts.value.map(part => masteryLabels[part.level] + ' ' + part.count).join('，') || '还没有表达')
</script>

<template>
  <div class="mastery-bar" role="img" :aria-label="summary" :title="summary">
    <span v-for="part in parts" :key="part.level" :class="'m-' + part.level" :style="{ flexGrow: part.count }"></span>
  </div>
</template>
