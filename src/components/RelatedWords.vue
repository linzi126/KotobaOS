<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { relatedWords, type Hit } from '../data/lookup'
import type { Entry } from '../data/schema'
import { normalized } from '../data/search-keys'
import { entries, sceneHue } from '../store'

// 词语关联：词库里共用汉字或同场景的表达，以及词典里共用汉字、还没收录的词。
const props = defineProps<{ entry: Entry }>()
const han = /\p{Script=Han}/u
const chars = computed(() => [...new Set([...props.entry.text].filter(char => han.test(char)))])

const mine = computed(() => {
  const others = entries.value.filter(item => item.id !== props.entry.id)
  const byKanji = others.filter(item => chars.value.some(char => item.text.includes(char)))
  const byScene = others.filter(item => !byKanji.includes(item) && item.sceneIds.some(id => props.entry.sceneIds.includes(id)))
  return { byKanji: byKanji.slice(0, 12), byScene: byScene.slice(0, 12) }
})
const collected = computed(() => new Set(entries.value.map(item => normalized(item.text))))
const dictionary = ref<Hit[]>([])
watch(() => props.entry.text, async text => {
  dictionary.value = chars.value.length ? (await relatedWords(text, 16).catch(() => [])).filter(hit => !collected.value.has(normalized(hit.word))).slice(0, 10) : []
}, { immediate: true })
const hue = computed(() => sceneHue(props.entry.sceneIds[0] ?? ''))
</script>

<template>
  <section v-if="mine.byKanji.length || mine.byScene.length || dictionary.length" class="related card" :style="{ '--h': hue }" aria-labelledby="related-title">
    <div class="related-head"><span class="lab">词语关联</span><h2 id="related-title" class="t">和「{{ entry.text }}」相关</h2></div>
    <div class="related-body">
      <template v-if="mine.byKanji.length">
        <h3>词库里共用汉字</h3>
        <div class="chips">
          <RouterLink v-for="item in mine.byKanji" :key="item.id" class="chip" :to="'/entry/' + item.id"><span lang="ja">{{ item.text }}</span><small class="muted">&nbsp;{{ item.meaning }}</small></RouterLink>
        </div>
      </template>
      <template v-if="mine.byScene.length">
        <h3>同一场景</h3>
        <div class="chips">
          <RouterLink v-for="item in mine.byScene" :key="item.id" class="chip" :to="'/entry/' + item.id"><span lang="ja">{{ item.text }}</span><small class="muted">&nbsp;{{ item.meaning }}</small></RouterLink>
        </div>
      </template>
      <template v-if="dictionary.length">
        <h3>还没收录的相关词（点开查词典）</h3>
        <div class="chips">
          <RouterLink v-for="item in dictionary" :key="item.word" class="chip" :to="{ path: '/add', query: { q: item.word } }"><span lang="ja">{{ item.word }}</span><small v-if="item.level" class="muted">&nbsp;{{ item.level }}</small></RouterLink>
        </div>
      </template>
    </div>
  </section>
</template>
