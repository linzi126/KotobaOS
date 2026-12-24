<script setup lang="ts">
import { computed, ref } from 'vue'
import { pictureFor } from '../data/pictures'
import type { Entry } from '../data/schema'

/** 词条的插图。有对得上的才显示；tile 用在列表里，没有图时放这个词的第一个字。 */
const props = defineProps<{ entry: Pick<Entry, 'text' | 'kind'>; tile?: boolean }>()
const failed = ref(false)
const name = computed(() => failed.value ? undefined : pictureFor(props.entry))
const base = import.meta.env.BASE_URL + 'pictures/'
const initial = computed(() => /[\p{L}\p{N}]/u.exec(props.entry.text)?.[0] ?? '')
</script>

<template>
  <span v-if="name || tile" class="picture" :class="{ tile, plain: !name }" aria-hidden="true">
    <img v-if="name" :key="name" :src="base + name + '.webp'" alt="" width="96" height="96" :loading="tile ? 'lazy' : 'eager'" decoding="async" draggable="false" @error="failed = true">
    <span v-else lang="ja">{{ initial }}</span>
  </span>
</template>
