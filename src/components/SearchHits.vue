<script setup lang="ts">
import { computed } from 'vue'
import { rememberQuery } from '../data/recent-search'
import { searchRank, type SearchHit } from '../data/search'
import EntryRow from './EntryRow.vue'

const props = defineProps<{ hits: SearchHit[]; query: string; hideMeaning?: boolean }>()
const main = computed(() => props.hits.filter(hit => hit.rank < searchRank.mention))
const mentions = computed(() => props.hits.filter(hit => hit.rank === searchRank.mention))
const canAdd = computed(() => /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(props.query))
</script>

<template>
  <div class="search-hits" @click="rememberQuery(query)">
    <p v-if="!hits.length" class="empty">词库里没有「{{ query.trim() }}」。<RouterLink v-if="canAdd" :to="{ path: '/add', query: { q: query.trim() } }">收录它</RouterLink></p>
    <ul v-if="main.length" class="entry-list"><EntryRow v-for="hit in main" :key="hit.entry.id" :entry="hit.entry" show-scenes :hide-meaning="hideMeaning" /></ul>
    <template v-if="mentions.length">
      <h2>例句或备注里提到</h2>
      <ul class="entry-list"><EntryRow v-for="hit in mentions" :key="hit.entry.id" :entry="hit.entry" show-scenes :hide-meaning="hideMeaning" /></ul>
    </template>
  </div>
</template>
