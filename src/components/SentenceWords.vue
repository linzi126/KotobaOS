<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { breakdown, breakdownIndex, shortMeaning, type SentenceWord } from '../data/breakdown'
import { allDeckWords } from '../data/lookup'
import type { Entry } from '../data/schema'
import { normalized } from '../data/search-keys'
import { entries } from '../store'
import WordPicture from './WordPicture.vue'

/** 短语和句子拆成词来记：每个词配读音、意思和图。已收录的点开看词条，没收录的点开查词典。 */
const props = defineProps<{ entry: Entry }>()
const words = ref<SentenceWord[]>([])
const mine = computed(() => new Map(entries.value.map(item => [normalized(item.text), item])))
const list = computed(() => words.value.map(word => {
  const own = mine.value.get(normalized(word.text))
  return { ...word, meaning: own?.meaning || shortMeaning(word.meaning), to: own ? '/entry/' + own.id : { path: '/add', query: { q: word.text } } }
}))
watch(() => props.entry.text, async text => {
  words.value = []
  if (props.entry.kind === 'word') return
  const deck = await allDeckWords().catch(() => [])
  if (text !== props.entry.text) return
  words.value = breakdown(text, breakdownIndex(deck)).filter(word => normalized(word.text) !== normalized(text))
}, { immediate: true })
</script>

<template>
  <section v-if="list.length" class="sentence-words" aria-label="拆开看">
    <h3>拆开看</h3>
    <ul>
      <li v-for="word in list" :key="word.text">
        <RouterLink :to="word.to">
          <WordPicture :entry="{ text: word.text, kind: 'word' }" tile />
          <span class="sw-text"><b lang="ja">{{ word.text }}</b><small v-if="word.reading && word.reading !== word.text" lang="ja">{{ word.reading }}</small><span>{{ word.meaning }}</span></span>
        </RouterLink>
      </li>
    </ul>
  </section>
</template>
