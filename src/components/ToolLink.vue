<script setup lang="ts">
import type { RouteLocationRaw } from 'vue-router'
import AppIcon, { type IconName } from './AppIcon.vue'

defineProps<{ to: RouteLocationRaw; icon: IconName; label: string; tone: 'blue' | 'coral' | 'amber' | 'green' }>()
</script>

<template><RouterLink class="tool" :class="'tone-' + tone" :to="to"><AppIcon :name="icon" /><span>{{ label }}</span></RouterLink></template>
