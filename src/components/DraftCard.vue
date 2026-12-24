<script setup lang="ts">
import WordPicture from './WordPicture.vue'
import { sizeClass } from '../text-size'
import { computed } from 'vue'
import { mojiUrl } from '../data/moji'
import type { Draft } from '../data/prepare'
import { kindLabels } from '../data/schema'
import { sceneNames } from '../store'
import SpeakButton from './SpeakButton.vue'

const props = defineProps<{ draft: Draft; busy?: boolean }>()
defineEmits<{ confirm: []; edit: []; skip: [] }>()
const value = computed(() => props.draft.value)
const scenes = computed(() => sceneNames(value.value.sceneIds))
</script>

<template>
  <article class="card draft" :aria-label="'待确认：' + value.text">
    <div class="draft-head">
      <WordPicture :entry="value" />
      <div class="grow">
        <p v-if="value.reading && value.reading !== value.text" class="reading" lang="ja">{{ value.reading }}</p>
        <p class="draft-text" :class="sizeClass(value.text)" lang="ja">{{ value.text }}</p>
      </div>
      <SpeakButton :text="value.text" />
      <a class="icon-button moji" :href="mojiUrl(value.text)" target="_blank" rel="noopener noreferrer" title="在 MOJi 辞書中查看" aria-label="在 MOJi 辞書中查看">M</a>
    </div>
    <p class="draft-meaning" :class="{ muted: !value.meaning }">{{ value.meaning || '（还没有中文意思：可以点「修改」填写，或用上面的 AI 聊天补全）' }}</p>
    <div class="draft-tags">
      <span class="pill">{{ kindLabels[value.kind] }}</span>
      <span v-for="scene in scenes" :key="scene.id" class="chip small">{{ scene.name }}</span>
      <span v-if="!scenes.length" class="pill">未分场景</span>
    </div>
    <p v-if="value.example" class="draft-example" lang="ja">{{ value.example }}<br v-if="value.exampleMeaning"><span class="muted">{{ value.exampleMeaning }}</span></p>
    <p v-if="value.note" class="hint note-text">{{ value.note }}</p>
    <p v-if="draft.duplicate" class="notice small">词库里已有「{{ draft.duplicate.text }}」<template v-if="draft.duplicate.meaning">（{{ draft.duplicate.meaning }}）</template>，确认后只补上场景和空着的内容。</p>
    <p v-if="draft.message" class="hint" role="status">{{ draft.message }}</p>
    <div class="actions">
      <button type="button" class="primary" :disabled="busy" @click="$emit('confirm')">{{ draft.duplicate ? '合并' : '确认收录' }}</button>
      <button type="button" class="ghost" :disabled="busy" @click="$emit('edit')">修改</button>
      <button type="button" class="ghost" :disabled="busy" @click="$emit('skip')">跳过</button>
    </div>
  </article>
</template>
