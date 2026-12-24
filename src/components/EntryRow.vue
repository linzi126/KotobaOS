<script setup lang="ts">
import WordPicture from './WordPicture.vue'
import { ref, watch } from 'vue'
import type { Entry } from '../data/schema'
import { isDue, mastery, masteryLabels } from '../data/srs'
import { sizeClass } from '../text-size'
import AppIcon from './AppIcon.vue'
import SceneChips from './SceneChips.vue'
import SpeakButton from './SpeakButton.vue'

const props = defineProps<{ entry: Entry; showScenes?: boolean; hideMeaning?: boolean }>()
// 遮住中文先回想，点一下只看这一条。
const peeked = ref(false)
watch(() => props.hideMeaning, () => { peeked.value = false })
</script>

<template>
  <li class="entry-row">
    <span class="row-lead" :title="masteryLabels[mastery(entry.card)]"><WordPicture :entry="entry" tile /><i :class="'dot m-' + mastery(entry.card)" aria-hidden="true"></i></span>
    <div class="entry-main">
    <RouterLink class="entry-link" :class="sizeClass(entry.text)" :to="'/entry/' + entry.id">
      <span class="entry-text" lang="ja">{{ entry.text }}<span v-if="entry.starred" role="img" aria-label="已收藏"> <AppIcon name="star" filled /></span></span>
      <span v-if="entry.reading && entry.reading !== entry.text" class="entry-reading" lang="ja">{{ entry.reading }}</span>
      <span v-if="!hideMeaning" class="entry-meaning">{{ entry.meaning || '—' }}</span>
      <span v-if="isDue(entry) || showScenes" class="entry-meta"><span v-if="isDue(entry)" class="pill due">待复习</span><SceneChips v-if="showScenes" :ids="entry.sceneIds" /></span>
    </RouterLink>
    <button v-if="hideMeaning && entry.meaning" type="button" class="meaning-mask" :class="{ peeked }" :aria-label="peeked ? undefined : '看中文意思'" @click="peeked = !peeked">{{ peeked ? entry.meaning : '' }}</button>
    </div>
    <SpeakButton :text="entry.text" />
  </li>
</template>
