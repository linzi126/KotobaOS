<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { Entry, Scene } from '../data/schema'
import type { ReadingGraph } from '../data/memories'
import SpeakButton from './SpeakButton.vue'
import MemoryNote from './MemoryNote.vue'

const props = defineProps<{ scene: Scene; words: Entry[]; graph: ReadingGraph; showChinese: boolean }>()
const route = useRoute()
const router = useRouter()
const base = computed(() => '/read/' + props.scene.id)
const focus = computed(() => props.words.find(word => word.id === route.query.word))
const gaps = ref(false)
const writing = ref(false)
const search = ref('')
const limit = ref(12)
const wordLimit = ref(16)
const filtered = computed(() => {
  const query = search.value.trim().toLowerCase()
  const words = gaps.value ? props.graph.missing : props.words
  return !query ? words : words.filter(w => [w.text, w.reading, w.meaning].some(v => v.toLowerCase().includes(query)))
})
const visible = computed(() => focus.value ? props.graph.byWord.get(focus.value.id) ?? [] : gaps.value ? [] : props.graph.memories)
const targets = computed(() => focus.value && !visible.value.length ? [focus.value] : props.graph.missing)
const writeLink = computed(() => ({ path: base.value, query: { tab: 'story', gaps: '1', word: focus.value?.id } }))
watch([search, gaps], () => { wordLimit.value = 16 })
watch(focus, () => { limit.value = 12 })
function select(word?: Entry) {
  void router.replace({ path: base.value, query: { word: word?.id } })
}
function saved() {
  writing.value = false
  gaps.value = false
  search.value = ''
}
</script>

<template>
  <section class="card connections" aria-label="词汇与片段">
    <div class="meter">
      <h2>已覆盖 {{ graph.byWord.size }} / {{ words.length }} 条表达</h2>
      <button class="link" :aria-pressed="gaps" @click="gaps = !gaps; select()">{{ gaps ? '查看全部' : '待补 ' + graph.missing.length + ' 条' }}</button>
    </div>
    <progress :value="graph.byWord.size" :max="words.length" aria-label="场景词汇覆盖"></progress>
    <p class="hint">点词看它出现的片段。仅统计本场景正文里匹配到的表达，通用词典例句不计入。</p>
    <input v-if="words.length > 16" v-model="search" type="search" aria-label="查找场景词汇" placeholder="查找日语、读音或释义">
    <div class="word-cloud">
      <button v-for="word in filtered.slice(0, wordLimit)" :key="word.id" class="word" :class="{ gap: !graph.byWord.has(word.id) }"
        :aria-pressed="focus?.id === word.id" @click="select(focus?.id === word.id ? undefined : word)">
        <span lang="ja">{{ word.text }}</span><small>{{ graph.byWord.get(word.id)?.length ?? '待补' }}</small>
      </button>
      <button v-if="filtered.length > wordLimit" class="link" @click="wordLimit += 32">更多词汇</button>
      <span v-if="!filtered.length" class="hint">{{ search ? '没有匹配的表达' : '所有表达都已关联片段' }}</span>
    </div>
    <div v-if="focus" class="selection">
      <RouterLink :to="'/entry/' + focus.id" lang="ja">{{ focus.text }} ↗</RouterLink>
      <span>{{ focus.reading }} {{ showChinese ? focus.meaning : '' }}</span>
      <button class="link" @click="select()">清除选择</button>
    </div>
    <div class="actions">
      <button class="ghost small" :aria-expanded="writing" @click="writing = !writing">{{ writing ? '收起原文' : '自己写片段' }}</button>
      <RouterLink v-if="targets.length && (!focus || !visible.length)" class="button primary small" :to="writeLink">为 {{ targets.length }} 条待补词写读物</RouterLink>
    </div>
  </section>
  <MemoryNote v-if="writing" :scene="scene" :words="words" :focus="focus" @saved="saved" />
  <p v-if="gaps && !focus && !writing" class="empty">{{ targets.length ? '选择上方一个待补词，单独为它添加用法，或一次补写多个词。' : '这个场景的词都已有对应片段。' }}</p>
  <p v-else-if="!visible.length && !writing" class="empty">还没有{{ focus ? '用到「' + focus.text + '」的' : '匹配的' }}片段。可以自己写，也可以复制待补词的提示词，请 AI 写短文、对话或特殊用法。</p>
  <template v-if="visible.length">
    <h2 class="count">{{ focus ? '含「' + focus.text + '」的片段' : '记忆片段' }} · {{ visible.length }}</h2>
    <article v-for="memory in visible.slice(0, limit)" :key="memory.id" class="card memory" :aria-label="memory.title">
      <p class="kicker">{{ memory.genre }} · {{ memory.source }}</p>
      <h2 lang="ja">{{ memory.title }}</h2>
      <div v-for="(line, index) in memory.lines" :key="index" class="paragraph">
        <p class="story-line" lang="ja"><template v-for="(part, i) in line.parts" :key="i"><RouterLink v-if="part.entryId" :class="{ focus: focus?.id === part.entryId }" :to="'/entry/' + part.entryId">{{ part.text }}</RouterLink><template v-else>{{ part.text }}</template></template> <SpeakButton :text="line.ja.replace(/^[^「」：:。]{1,10}[：:]\s*/u, '')" /></p>
        <p v-if="showChinese && line.zh" class="reader-zh">{{ line.zh }}</p>
      </div>
      <p v-if="showChinese && memory.translation" class="reader-zh">{{ memory.translation }}</p>
      <footer class="word-cloud"><span class="hint">片段中的词</span>
        <button v-for="word in memory.words" :key="word.id" lang="ja" class="word" :aria-pressed="focus?.id === word.id" @click="select(word)">{{ word.text }}</button>
      </footer>
    </article>
    <button v-if="visible.length > limit" class="ghost" @click="limit += 12">更多片段</button>
  </template>
</template>

<style scoped>
.connections { background: linear-gradient(125deg, var(--green-soft), var(--surface) 65%); }
.meter, .selection, .word-cloud { display: flex; flex-wrap: wrap; align-items: center; gap: .45rem; }
.meter { justify-content: space-between; }
.meter h2, .hint { margin: 0; }
progress { width: 100%; height: .55rem; accent-color: var(--green-ink); }
.word-cloud, .selection, input { margin-top: .8rem; }
.word { min-height: 2.25rem; border: 1px solid var(--line); background: var(--surface); color: var(--green-ink); border-radius: 2rem; padding: .3rem .8rem; max-width: 100%; overflow-wrap: anywhere; }
.word.gap { color: var(--amber-ink); background: var(--amber-soft); }
.word[aria-pressed=true] { background: var(--green-ink); color: var(--surface); }
.selection { background: var(--surface-2); padding: .75rem; border-radius: var(--radius-sm); }
.selection button { margin-left: auto; }
.actions { margin-bottom: 0; }
.memory, .connections { overflow-wrap: anywhere; }
.memory .kicker { color: var(--green-ink); }
.paragraph { margin: 1rem 0; }
.focus { background: var(--green-soft); }
footer { border-top: 1px solid var(--line); padding-top: .85rem; }
.reader-zh { white-space: pre-line; }
.count { font-size: 1rem; color: var(--ink-2); }
</style>
