<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{ current: 'review' | 'dictation'; sceneId?: string }>()
const query = computed(() => props.sceneId ? { scene: props.sceneId } : {})
</script>

<template>
  <nav class="practice-tabs" aria-label="练习方式">
    <RouterLink :to="{ path: '/review', query }" :class="{ selected: current === 'review' }" :aria-current="current === 'review' ? 'page' : undefined">记忆卡片</RouterLink>
    <RouterLink :to="{ path: '/dictation', query }" :class="{ selected: current === 'dictation' }" :aria-current="current === 'dictation' ? 'page' : undefined">听写</RouterLink>
  </nav>
</template>
