<script setup lang="ts">
import { computed } from 'vue'
import { sceneNames } from '../store'

const props = defineProps<{ ids: string[]; link?: boolean }>()
const list = computed(() => sceneNames(props.ids))
</script>

<template>
  <span v-if="list.length" class="scene-chips">
    <template v-for="scene in list" :key="scene.id">
      <RouterLink v-if="link" class="chip small" :to="'/scene/' + scene.id">{{ scene.icon }} {{ scene.name }}</RouterLink>
      <span v-else class="chip small">{{ scene.icon }} {{ scene.name }}</span>
    </template>
  </span>
</template>
