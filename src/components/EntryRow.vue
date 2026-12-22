<script setup lang="ts">
import type { Entry } from '../data/schema'
import { isDue, mastery, masteryLabels } from '../data/srs'
import AppIcon from './AppIcon.vue'
import SceneChips from './SceneChips.vue'
import SpeakButton from './SpeakButton.vue'

defineProps<{ entry: Entry; showScenes?: boolean }>()
</script>

<template>
  <li class="entry-row">
    <i :class="'dot m-' + mastery(entry.card)" :title="masteryLabels[mastery(entry.card)]" aria-hidden="true"></i>
    <RouterLink class="entry-link" :to="'/entry/' + entry.id">
      <span class="entry-text" lang="ja">{{ entry.text }}<span v-if="entry.starred" role="img" aria-label="已收藏"> <AppIcon name="star" filled /></span></span>
      <span v-if="entry.reading && entry.reading !== entry.text" class="entry-reading" lang="ja">{{ entry.reading }}</span>
      <span class="entry-meaning">{{ entry.meaning || '—' }}</span>
      <SceneChips v-if="showScenes" :ids="entry.sceneIds" />
    </RouterLink>
    <span v-if="isDue(entry)" class="pill due">待复习</span>
    <SpeakButton :text="entry.text" />
  </li>
</template>
