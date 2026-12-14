<script setup lang="ts">
import { computed } from 'vue'
import { groupScenes } from '../data/scenes'
import { scenes } from '../store'

const model = defineModel<string[]>({ required: true })
const groups = computed(() => groupScenes(scenes.value))
function toggle(id: string) {
  model.value = model.value.includes(id) ? model.value.filter(value => value !== id) : [...model.value, id]
}
</script>

<template>
  <div class="scene-picker">
    <div v-for="group in groups" :key="group.name" class="picker-group">
      <span class="picker-label">{{ group.name }}</span>
      <button v-for="scene in group.scenes" :key="scene.id" type="button" class="chip" :class="{ on: model.includes(scene.id) }"
        :aria-pressed="model.includes(scene.id)" @click="toggle(scene.id)">{{ scene.icon }} {{ scene.name }}</button>
    </div>
    <RouterLink class="small-link" to="/scenes">管理场景</RouterLink>
  </div>
</template>
