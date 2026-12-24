<script setup lang="ts">
import AppIcon, { type IconName } from './AppIcon.vue'

/** 页面标题前的板块标记；颜色跟着当前板块走（App.vue 里的 data-section）。 */
defineProps<{ icon: IconName }>()
</script>

<template><span class="section-mark" aria-hidden="true"><AppIcon :name="icon" /></span></template>
