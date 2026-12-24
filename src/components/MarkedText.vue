<script setup lang="ts">
import { computed } from 'vue'
import { formIn } from '../data/reader'

/** 例句里把要记的词标出来，变形后的写法也认得。 */
const props = defineProps<{ sentence: string; word: string }>()
const parts = computed(() => {
  const form = formIn(props.sentence, props.word)
  return form && form !== props.sentence ? props.sentence.split(form).flatMap((text, index) => index ? [{ text: form, on: true }, { text, on: false }] : [{ text, on: false }]) : [{ text: props.sentence, on: false }]
})
</script>

<template><template v-for="(part, index) in parts" :key="index"><mark v-if="part.on">{{ part.text }}</mark><template v-else>{{ part.text }}</template></template></template>
