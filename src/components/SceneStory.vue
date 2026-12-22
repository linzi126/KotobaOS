<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Entry, Scene } from '../data/schema'
import { coverage, deleteStory, highlight, nextPlan, parseStoryReply, pendingEntries, saveStory, storyPrompt, undoStory } from '../data/stories'
import { entries as allEntries, stories } from '../store'
import ChatAiPanel from './ChatAiPanel.vue'
import SpeakButton from './SpeakButton.vue'

const props = defineProps<{ scene: Scene; entries: Entry[]; showChinese: boolean }>()
const message = ref('')
const failed = ref(false)
const canUndo = ref(false)
const busy = ref(false)
const confirming = ref('')

const byId = computed(() => new Map(allEntries.value.map(entry => [entry.id, entry])))
const own = computed(() => stories.value.filter(story => story.sceneId === props.scene.id))
const pending = computed(() => pendingEntries(props.entries, own.value))
const plan = computed(() => nextPlan(props.entries, own.value))
const genre = ref('')
const prompt = computed(() => plan.value.add.length ? storyPrompt(props.scene, plan.value, byId.value, genre.value) : '')
const lines = (value: string) => value.split('\n').map(line => line.trim()).filter(Boolean)
const shown = computed(() => [...own.value].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(story => {
  const result = coverage(story, byId.value)
  const body = lines(story.body)
  const translation = lines(story.translation)
  // 段数对得上才逐段对照，否则译文整段放在最后。
  const paired = body.length === translation.length
  return {
    story, used: result.used.size, translation: paired ? [] : translation,
    skipped: result.missing.map(entry => ({ entry, reason: result.reasons.get(entry.id) })),
    body: body.map((text, index) => ({
      text, parts: highlight(text, result.used), zh: paired ? translation[index] : '',
      speech: text.replace(/^[^「」：:。]{1,10}[：:]\s*/u, ''),
    })),
  }
}))

async function run(task: () => Promise<string>, undoable: boolean) {
  busy.value = true
  failed.value = false
  try { message.value = await task(); canUndo.value = undoable }
  catch (error) { failed.value = true; message.value = error instanceof Error ? error.message : '保存失败。' }
  finally { busy.value = false }
}
function apply(reply: string, done: () => void) {
  void run(async () => {
    const current = plan.value
    const story = parseStoryReply(reply, props.scene.id, current)
    await saveStory(story)
    done()
    const left = current.add.filter(entry => !story.entryIds.includes(entry.id))
    return '已保存「' + story.title + '」。' + (left.length ? '这些没有写进去，留到下次再加：' + left.map(entry => entry.text).join('、') : '')
  }, true)
}
function remove(id: string) {
  confirming.value = ''
  void run(async () => { await deleteStory(id); return '文章已删除，里面的表达可以重新写进新文章。' }, true)
}
function undo() { void run(async () => await undoStory() ? '已撤销。' : '没有可以撤销的改动。', false) }
</script>

<template>
  <p v-if="message" class="notice" :class="{ error: failed }" :role="failed ? 'alert' : 'status'">{{ message }} <button v-if="canUndo && !failed" type="button" class="link" :disabled="busy" @click="undo">撤销</button></p>

  <section v-if="plan.add.length" class="card" aria-label="写文章">
    <h2 v-if="plan.story">有 {{ pending.length }} 条新表达还没写进文章</h2>
    <h2 v-else>{{ own.length ? '写新的一篇' : '把收录的表达写成一篇文章' }}</h2>
    <p class="muted">{{ plan.story ? '会在「' + plan.story.title + '」的基础上加进去，原来的内容保留。' : '收录时准备好的例句和场景句会作为素材一起放进提示词。' }}</p>
    <p lang="ja">{{ plan.add.map(entry => entry.text).join('、') }}</p>
    <p v-if="pending.length > plan.add.length" class="hint">一篇最多 30 条，其余 {{ pending.length - plan.add.length }} 条保存后接着写。</p>
    <label v-if="!plan.story">文章体裁
      <select v-model="genre">
        <option value="">按场景选择</option>
        <option v-for="kind in ['生活随笔', '实用说明文', '工作邮件', '会议纪要', '项目周报', '公告通知', '日常对话']" :key="kind">{{ kind }}</option>
      </select>
    </label>
    <ChatAiPanel compact :prompt="prompt" :count="plan.add.length" :storage-key="'kotoba-story-reply-' + scene.id" apply-label="核对并保存文章" :busy="busy" @apply="apply" />
  </section>

  <article v-for="{ story, used, body, translation, skipped } in shown" :key="story.id" class="card" :aria-label="story.title">
    <h2 lang="ja">{{ story.title }}</h2>
    <p class="hint">{{ story.genre ? story.genre + ' · ' : '' }}用上了 {{ used }} 条收录的表达 · 由 AI 写成，请留意是否自然</p>
    <div v-for="(line, index) in body" :key="index">
      <p class="story-line" lang="ja"><template v-for="(part, i) in line.parts" :key="i"><RouterLink v-if="part.entryId" :to="'/entry/' + part.entryId">{{ part.text }}</RouterLink><template v-else>{{ part.text }}</template></template> <SpeakButton :text="line.speech" /></p>
      <p v-if="showChinese && line.zh" class="reader-zh">{{ line.zh }}</p>
    </div>
    <template v-if="showChinese"><p v-for="(line, index) in translation" :key="index" class="reader-zh">{{ line }}</p></template>
    <div v-if="skipped.length" class="hint"><p>没有写进这篇的表达：</p><ul><li v-for="item in skipped" :key="item.entry.id"><RouterLink :to="'/entry/' + item.entry.id" lang="ja">{{ item.entry.text }}</RouterLink>{{ item.reason ? '：' + item.reason : '' }}</li></ul></div>
    <div class="actions">
      <button v-if="confirming !== story.id" type="button" class="ghost small danger" @click="confirming = story.id">删除文章</button>
      <template v-else><span class="small">确定删除？</span><button type="button" class="small danger" :disabled="busy" @click="remove(story.id)">删除</button><button type="button" class="ghost small" @click="confirming = ''">取消</button></template>
    </div>
  </article>
  <p v-if="!plan.add.length && !shown.length" class="empty">这个场景还没有表达。</p>
  <p v-else-if="!plan.add.length" class="hint">这个场景收录的表达都已处理。再收录新词后，这里会提示把它们加进文章。</p>
</template>
