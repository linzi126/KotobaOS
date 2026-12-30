<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { normalized } from '../data/search-keys'
import { lookupDetail, relatedWords, searchWords, type Hit, type LookupDetail } from '../data/lookup'
import { within } from '../data/within'
import { entries } from '../store'
import SpeakButton from './SpeakButton.vue'

// 收录页的离线词典：输入时模糊查询，点开看中文意思、日语解释、例句和相关词，直接收录。
const props = defineProps<{ query: string; busy?: boolean }>()
const emit = defineEmits<{ add: [detail: LookupDetail] }>()

const hits = ref<Hit[]>([])
const meanings = ref(new Map<string, string>())
const searching = ref(false)
const error = ref('')
const open = ref<LookupDetail>()
const related = ref<Hit[]>([])
const dialog = ref<HTMLElement>()
let lastFocus: HTMLElement | null = null
let timer: number | undefined
let run = 0

// 维基词典的中文意思已用作主意思时不再重复列出。
const otherZh = computed(() => {
  if (!open.value || open.value.meaningSource === '中文维基词典') return []
  const main = open.value.meaning.replace(/[\s，,；;、]/gu, '')
  return open.value.zh.filter(item => !main.includes(item.replace(/[\s，,；;、]/gu, '')))
})
const collected = computed(() => new Set(entries.value.map(entry => normalized(entry.text))))
const isCollected = (word: string) => collected.value.has(normalized(word))

watch(() => props.query, value => {
  clearTimeout(timer)
  run++
  searching.value = false
  const query = value.trim()
  if (!query || query.length > 20 || /\n/u.test(value.trim())) { hits.value = []; error.value = ''; return }
  timer = window.setTimeout(() => void search(query), 250)
}, { immediate: true })
onUnmounted(() => { clearTimeout(timer); run++; opening++; document.body.style.overflow = '' })

async function search(query: string) {
  const current = ++run
  searching.value = true
  error.value = ''
  try {
    const result = await searchWords(query, 12)
    if (current !== run) return
    hits.value = result
    // 中文意思按需补上（来自本地 JLPT 词典）。
    for (const hit of result) {
      if (hit.meaning || meanings.value.has(hit.word)) continue
      void lookupDetail(hit.word, hit.reading).then(detail => {
        if (detail.meaning) meanings.value = new Map(meanings.value).set(hit.word, detail.meaning)
      }).catch(() => undefined)
    }
  } catch (cause) {
    if (current === run) error.value = cause instanceof Error ? cause.message : '词典查询失败。'
  } finally {
    if (current === run) searching.value = false
  }
}

// 点开后又关掉、换了词或离开页面，晚返回的结果不再弹出来，也不锁住页面滚动。
let opening = 0
async function show(hit: Pick<Hit, 'word' | 'reading'>) {
  const current = ++opening
  if (!open.value) lastFocus = document.activeElement as HTMLElement | null
  const detail = await within(lookupDetail(hit.word, hit.reading), 10_000, undefined)
  if (current !== opening) return
  if (!detail) { error.value = '词典没有回应，请稍后再点一次。'; return }
  error.value = ''
  open.value = detail
  related.value = []
  document.body.style.overflow = 'hidden'
  await nextTick()
  dialog.value?.querySelector<HTMLElement>('.close')?.focus()
  const words = await relatedWords(hit.word, 10).catch(() => [])
  if (current === opening) related.value = words
}
function close() {
  opening++
  open.value = undefined
  document.body.style.overflow = ''
  lastFocus?.focus()
}
function add() {
  if (!open.value) return
  emit('add', open.value)
  close()
}
</script>

<template>
  <section v-if="hits.length || searching || error" class="dict" aria-label="词典查询">
    <div class="dict-head">
      <h2>词典</h2>
      <span class="muted small" role="status">{{ searching ? '查询中…' : error || `${hits.length} 个结果，点开查看详情` }}</span>
    </div>
    <div class="word-grid">
      <button v-for="hit in hits" :key="hit.word + hit.reading" type="button" class="word-card" :class="{ done: isCollected(hit.word) }"
        :aria-label="'查看 ' + hit.word" @click="show(hit)">
        <span class="w" lang="ja">{{ hit.word }}<small v-if="hit.level" class="lv">{{ hit.level }}</small></span>
        <span v-if="hit.reading" class="r" lang="ja">{{ hit.reading }}</span>
        <span class="m">{{ hit.meaning || meanings.get(hit.word) || ' ' }}</span>
        <span v-if="isCollected(hit.word)" class="tick" aria-label="已收录">✓</span>
      </button>
    </div>
  </section>

  <Teleport to="body">
    <div v-if="open" class="overlay" role="dialog" aria-modal="true" :aria-label="open.word + ' 词条详情'" @click.self="close" @keydown.esc="close">
      <div ref="dialog" class="sheet">
        <button type="button" class="close" aria-label="关闭详情" @click="close">✕</button>
        <div class="sheet-chips">
          <span v-if="open.level" class="chip small">JLPT {{ open.level }}</span>
          <span v-if="open.pos" class="chip small">{{ open.pos }}</span>
          <span v-if="isCollected(open.word)" class="chip small done">已收录</span>
        </div>
        <h2 class="sheet-word" lang="ja">{{ open.word }} <SpeakButton :text="open.word" /></h2>
        <p v-if="open.reading" class="sheet-reading" lang="ja">{{ open.reading }}</p>

        <section class="sheet-block">
          <h3>中文意思<span v-if="open.meaningSource" class="source">{{ open.meaningSource }}</span></h3>
          <p v-if="open.meaning">{{ open.meaning }}<small v-if="!open.meaningChecked" class="muted">（自动匹配，仅供参考）</small></p>
          <p v-else class="muted">本地词典没有中文意思。收录后可在设置里批量补中文。</p>
          <template v-if="otherZh.length">
            <h4>中文维基词典</h4>
            <ol class="defs"><li v-for="item in otherZh" :key="item">{{ item }}</li></ol>
          </template>
        </section>
        <section v-if="open.definitions.length" class="sheet-block">
          <h3>日语解释<span class="source">{{ open.definitionSource === 'n' ? '日本語 WordNet' : '日本語ウィクショナリー' }}</span></h3>
          <ol class="defs" lang="ja"><li v-for="item in open.definitions" :key="item">{{ item }}</li></ol>
          <p v-if="open.definitionSource === 'n'" class="hint">这条解释由英文 WordNet 翻译而来，可能有些生硬。</p>
        </section>
        <section v-if="open.examples.length" class="sheet-block">
          <h3>例句</h3>
          <ul class="examples">
            <li v-for="item in open.examples" :key="item.ja"><span lang="ja">{{ item.ja }}</span><br v-if="item.zh"><small v-if="item.zh" class="muted">{{ item.zh }}</small></li>
          </ul>
        </section>
        <section v-if="related.length" class="related">
          <div class="related-head"><span class="lab">相关词语</span><span class="muted small">共用汉字</span></div>
          <div class="related-body">
            <button v-for="item in related" :key="item.word" type="button" class="chip" :class="{ on: isCollected(item.word) }"
              @click="show(item)"><span lang="ja">{{ item.word }}</span><small v-if="item.level">&nbsp;{{ item.level }}</small></button>
          </div>
        </section>

        <div class="actions">
          <button type="button" class="primary" :disabled="busy" @click="add">{{ isCollected(open.word) ? '已收录 · 补充空白项' : '直接收录' }}</button>
          <button type="button" class="ghost" @click="close">关闭</button>
        </div>
        <p class="muted small credit">数据：JLPT 词库（CC BY-NC 4.0）、LDream 词典、维基词典（CC BY-SA 4.0）、日本語 WordNet、JMdict（EDRDG）。</p>
      </div>
    </div>
  </Teleport>
</template>
