<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Entry, Scene } from '../data/schema'
import { coverage, deleteStory, highlight, isManagedStory, nextPlan, parseStoryReply, pendingEntries, saveStory, storyPrompt, undoStory } from '../data/stories'
import { formatsFor, speechLine } from '../data/reading-context'
import { stories } from '../store'
import ChatAiPanel from './ChatAiPanel.vue'
import SpeakButton from './SpeakButton.vue'

const props = defineProps<{ scene: Scene; entries: Entry[]; missing: Entry[]; targets?: Entry[]; previous: string[]; showChinese: boolean }>()
const message = ref('')
const failed = ref(false)
const canUndo = ref(false)
const busy = ref(false)
const confirming = ref('')

const byId = computed(() => new Map(props.entries.map(entry => [entry.id, entry])))
const own = computed(() => stories.value.filter(story => story.sceneId === props.scene.id))
const pending = computed(() => props.targets ?? props.missing)
const extend = ref(false)
const finished = ref(false)
const batch = computed(() => pending.value.slice(0, 8))
const continuation = computed(() => props.targets ? undefined : nextPlan(props.entries, own.value, batch.value))
const plan = computed(() => extend.value && continuation.value?.story
  ? continuation.value : nextPlan(props.entries, [], batch.value))
const genre = ref('')
const task = ref('')
const prompt = computed(() => plan.value.add.length
  ? storyPrompt(props.scene, plan.value, byId.value, genre.value, task.value, props.previous) : '')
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
      speech: speechLine(text, story.genre),
    })),
  }
}))

async function run(task: () => Promise<string>, undoable: boolean) {
  if (busy.value) return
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
    if (!story.genre && genre.value.trim()) story.genre = genre.value.trim()
    if (!isManagedStory(story)) throw new Error('请填写实际读物形式。')
    await saveStory(story)
    finished.value = props.previous.length > 0
    extend.value = false
    done()
    const left = pendingEntries(current.add, [story])
    return '已保存「' + story.title + '」。' + (left.length ? '这些没有写进去，留到下次再加：' + left.map(entry => entry.text).join('、') : '')
  }, true)
}
function remove(id: string) {
  confirming.value = ''
  void run(async () => { await deleteStory(id); return '文章已删除，里面的表达可以重新写进新文章。' }, true)
}
function undo() { finished.value = false; void run(async () => await undoStory() ? '已撤销。' : '没有可以撤销的改动。', false) }
</script>

<template>
  <p v-if="message" class="notice" :class="{ error: failed }" :role="failed ? 'alert' : 'status'">{{ message }} <button v-if="canUndo && !failed" type="button" class="link" :disabled="busy" @click="undo">撤销</button></p>

  <section v-if="plan.add.length && !finished" class="card" aria-label="AI 读物任务">
    <h2 v-if="previous.length">换个场合再练</h2>
    <h2 v-else>AI 待补 · {{ pending.length }} 条表达</h2>
    <p v-if="previous.length" class="hint">已有{{ previous.join('、') }}。这次另写一篇，保留原文。</p>
    <p lang="ja">{{ plan.add.map(entry => entry.text).join('、') }}</p>
    <p v-if="pending.length > plan.add.length" class="hint">本次写 {{ plan.add.length }} 条，其余 {{ pending.length - plan.add.length }} 条保存后接着写。</p>
    <label v-if="continuation?.story"><input v-model="extend" type="checkbox"> 续写「{{ continuation.story.title }}」</label>
    <label>使用情境（选填）<input v-model="task" maxlength="160" placeholder="谁在什么情况下，要办什么事？"></label>
    <label v-if="!plan.story">读物形式（选填）
      <input v-model="genre" maxlength="40" list="scene-formats" placeholder="留空自动选择，或输入任意形式">
      <datalist id="scene-formats"><option v-for="kind in formatsFor(scene.name)" :key="kind" :value="kind" /></datalist>
    </label>
    <p v-if="!plan.story" class="hint">例如{{ formatsFor(scene.name).slice(0, 3).join('、') }}。</p>
    <p class="hint">复制任务给 AI Agent，粘贴返回的 JSON。系统会核对正文中的词汇，再更新场景覆盖。</p>
    <ChatAiPanel compact :prompt="prompt" :count="plan.add.length" :storage-key="'kotoba-story-reply-' + scene.id" apply-label="导入 AI 读物" :busy="busy" @apply="apply" />
  </section>

  <article v-for="{ story, used, body, translation, skipped } in shown" :key="story.id" class="card" :aria-label="story.title">
    <h2 lang="ja">{{ story.title }}</h2>
    <p class="hint">{{ story.genre ? story.genre + ' · ' : '' }}用上了 {{ used }} 条收录的表达{{ isManagedStory(story) ? ' · AI 读物' : ' · 历史存档，不计入覆盖' }}</p>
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
  <p v-if="finished || (targets && !plan.add.length)" class="hint">本次待补词已处理。<RouterLink :to="'/read/' + scene.id">查看场景覆盖情况</RouterLink></p>

  <p v-else-if="!plan.add.length" class="hint">当前没有待补的表达。<RouterLink :to="'/read/' + scene.id">返回记忆片段</RouterLink></p>
</template>
