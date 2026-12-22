<script setup lang="ts">
import { sceneMark } from '../data/scenes'

defineProps<{ icon: string; name: string; size?: 'sm' | 'lg' }>()
</script>

<template>
  <span class="scene-mark" :class="size" lang="ja" aria-hidden="true">{{ sceneMark(icon, name) }}</span>
</template>
