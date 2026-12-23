<script setup lang="ts">
import { computed, ref } from 'vue'
import { clearRecent, recent, rememberQuery } from '../data/recent-search'
import type { Entry } from '../data/schema'
import { entries } from '../store'

const query = defineModel<string>({ required: true })
const field = ref<HTMLInputElement>()
const panel = ref<HTMLElement>()
const open = ref(false)
const viewed = computed(() => {
  const byId = new Map(entries.value.map(entry => [entry.id, entry]))
  return recent.value.viewed.map(id => byId.get(id)).filter((entry): entry is Entry => Boolean(entry)).slice(0, 8)
})
const show = computed(() => open.value && !query.value.trim() && (recent.value.queries.length > 0 || viewed.value.length > 0))

function blur(event: FocusEvent) {
  if (!panel.value?.contains(event.relatedTarget as Node | null)) open.value = false
}
function submit(event: KeyboardEvent) {
  // 日语输入法按回车是确认候选字。
  if (event.isComposing) return
  rememberQuery(query.value)
  field.value?.blur()
}
</script>

<template>
  <div class="search-box" @focusout="blur" @keydown.esc="open = false">
    <div class="search-row">
      <!-- 不用 v-model：它要等输入法确认才更新，这里要边打边搜。 -->
      <input ref="field" type="search" class="search" :value="query" placeholder="日语、罗马音、中文" aria-label="搜索" enterkeyhint="search"
        autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"
        @input="query = ($event.target as HTMLInputElement).value" @focus="open = true" @keydown.enter="submit">
      <slot />
    </div>
    <div v-if="show" ref="panel" class="recent-search" role="group" aria-label="最近的搜索" @mousedown.prevent>
      <template v-if="viewed.length">
        <h2>最近看过</h2>
        <div class="recent-list"><RouterLink v-for="entry in viewed" :key="entry.id" class="chip" lang="ja" :to="'/entry/' + entry.id">{{ entry.text }}</RouterLink></div>
      </template>
      <template v-if="recent.queries.length">
        <h2>最近搜过</h2>
        <div class="recent-list"><button v-for="item in recent.queries" :key="item" type="button" class="chip" @click="query = item">{{ item }}</button></div>
      </template>
      <button type="button" class="link small" @click="clearRecent">清除记录</button>
    </div>
  </div>
</template>
