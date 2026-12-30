<script setup lang="ts">
import { sceneNames } from '../store'
import SentenceWords from '../components/SentenceWords.vue'
import MarkedText from '../components/MarkedText.vue'
import { sizeClass } from '../text-size'
import AppIcon from '../components/AppIcon.vue'
import RelatedWords from '../components/RelatedWords.vue'
import { liveQuery } from 'dexie'
import { computed, onUnmounted, ref, shallowRef } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import EntryForm from '../components/EntryForm.vue'
import SceneChips from '../components/SceneChips.vue'
import SpeakButton from '../components/SpeakButton.vue'
import { db } from '../data/db'
import { deleteEntry, patchEntry, resetProgress, updateEntry, type FormValue } from '../data/entries'
import { kindLabels, type Entry, type ReviewLog } from '../data/schema'
import { rememberViewed } from '../data/recent-search'
import { mastery, masteryLabels, ratings } from '../data/srs'

const route = useRoute()
const router = useRouter()
const id = String(route.params.id)
rememberViewed(id)
const entry = shallowRef<Entry | null>()
const history = shallowRef<ReviewLog[]>([])
const message = ref('')
const busy = ref(false)
const confirmDelete = ref(false)
const confirmReset = ref(false)
const formKey = ref(0)
// 平时只看卡片，点「编辑」才显示表单。
const editing = ref(false)

const subscription = liveQuery(() => db.entries.get(id)).subscribe(value => { entry.value = value ?? null })
const logSubscription = liveQuery(() => db.reviewLog.where('entryId').equals(id).reverse().sortBy('createdAt')).subscribe(value => { history.value = value })
onUnmounted(() => { subscription.unsubscribe(); logSubscription.unsubscribe() })

const initial = computed<FormValue | undefined>(() => entry.value ? {
  kind: entry.value.kind, text: entry.value.text, reading: entry.value.reading, meaning: entry.value.meaning,
  example: entry.value.example, exampleMeaning: entry.value.exampleMeaning, note: entry.value.note,
  source: entry.value.source, sceneIds: entry.value.sceneIds,
} : undefined)

const time = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
const modeLabels: Record<ReviewLog['mode'], string> = { recognize: '认读', produce: '说日语', cloze: '填空', legacy: '旧版复习' }
const ratingLabel = (value: number) => ratings.find(rating => rating.grade === value)?.label ?? String(value)

async function save(value: FormValue) {
  busy.value = true
  message.value = ''
  try {
    await updateEntry(id, value)
    message.value = '已保存。'
    editing.value = false
  } catch (error) {
    message.value = '保存失败：' + (error instanceof Error ? error.message : '未知错误')
  } finally {
    busy.value = false
  }
}

async function toggleStar() {
  if (entry.value) await patchEntry(id, { starred: !entry.value.starred })
}

async function reset() {
  await resetProgress(id)
  confirmReset.value = false
  message.value = '学习进度已清空，下次作为新表达出现。'
}

async function remove() {
  await deleteEntry(id)
  await router.replace('/library')
}
</script>

<template>
  <template v-if="entry && initial">
    <header class="page-head">
      <div>
        <RouterLink class="back" to="/library"><AppIcon name="back" />词库</RouterLink>
      </div>
      <div class="actions">
      <button v-if="!editing" type="button" class="ghost" @click="editing = true; message = ''">编辑</button>
      <button type="button" class="ghost" :aria-pressed="entry.starred" @click="toggleStar"><AppIcon name="star" :filled="entry.starred" />{{ entry.starred ? '已收藏' : '收藏' }}</button>
      </div>
    </header>
    <p v-if="message" class="notice" role="status">{{ message }}</p>

    <section v-if="!editing" class="card entry-card" aria-label="表达内容">
      <p v-if="entry.reading && entry.reading !== entry.text" class="ec-reading" lang="ja">{{ entry.reading }}</p>
      <div class="ec-text" :class="sizeClass(entry.text)" lang="ja"><h1>{{ entry.text }}</h1><SpeakButton :text="entry.text" /></div>
      <p class="ec-meaning" :class="{ muted: !entry.meaning }">{{ entry.meaning || '还没有中文意思，点「编辑」补上。' }}</p>
      <div class="ec-tags">
        <span class="chip small">{{ kindLabels[entry.kind] }}</span>
        <span class="chip small"><i :class="'dot m-' + mastery(entry.card)"></i>{{ masteryLabels[mastery(entry.card)] }}</span>
        <SceneChips :ids="entry.sceneIds" link />
      </div>
      <div v-if="entry.example" class="ec-block quote">
        <h3>例句</h3>
        <p lang="ja" class="ec-example"><MarkedText :sentence="entry.example" :word="entry.text" /> <SpeakButton :text="entry.example" /></p>
        <p v-if="entry.exampleMeaning" class="muted">{{ entry.exampleMeaning }}</p>
      </div>
      <SentenceWords :entry="entry" />
      <div v-if="entry.note" class="ec-block">
        <h3>备注</h3>
        <p class="note-text">{{ entry.note }}</p>
      </div>
      <p v-if="entry.source" class="hint">来源：{{ entry.source }}</p>
    </section>
    <section v-else class="card" aria-label="编辑表达">
      <div class="section-head ec-edit-head">
        <h2>编辑</h2>
        <button type="button" class="ghost" @click="editing = false">取消</button>
      </div>
      <EntryForm :key="formKey" :initial="initial" :editing-id="id" submit-label="保存修改" :busy="busy" @save="save" />
    </section>

    <section v-if="entry.sceneIds.length && !editing" class="card" aria-label="场景记忆">
      <h2>回到这个词的场景</h2>
      <div class="chips">
        <RouterLink v-for="item in sceneNames(entry.sceneIds)" :key="item.id" class="chip"
          :to="{ path: '/read/' + item.id, query: { word: entry.id } }">{{ item.name }} · 记忆片段</RouterLink>
      </div>
    </section>
    <RelatedWords :entry="entry" />

    <section class="card" aria-labelledby="progress-title">
      <h2 id="progress-title">记忆进度</h2>
      <dl class="facts">
        <div><dt>掌握程度</dt><dd><i :class="'dot m-' + mastery(entry.card)"></i>{{ masteryLabels[mastery(entry.card)] }}</dd></div>
        <div><dt>下次复习</dt><dd>{{ entry.card.state === 0 ? '尚未开始' : time.format(new Date(entry.due)) }}</dd></div>
      </dl>
      <details>
        <summary>详细记录</summary>
        <dl class="facts">
        <div><dt>记忆稳定性</dt><dd>{{ entry.card.state === 0 ? '—' : entry.card.stability.toFixed(1) + ' 天' }}</dd></div>
        <div><dt>复习 / 遗忘</dt><dd>{{ entry.card.reps }} 次 / {{ entry.card.lapses }} 次</dd></div>
        <div><dt>收录时间</dt><dd>{{ time.format(new Date(entry.createdAt)) }}</dd></div>
        </dl>
        <ul v-if="history.length" class="plain-list" aria-label="复习记录">
          <li v-for="log in history" :key="log.id">{{ time.format(new Date(log.createdAt)) }} · {{ modeLabels[log.mode] }} · {{ ratingLabel(log.rating) }}</li>
        </ul>
      </details>
    </section>

    <section class="entry-more" aria-labelledby="danger-title">
      <h3 id="danger-title">其他操作</h3>
      <div class="actions">
        <button v-if="!confirmReset" type="button" class="ghost" @click="confirmReset = true">重新开始学习</button>
        <template v-else>
          <span>清空记忆进度（复习记录保留）？</span>
          <button type="button" @click="reset">确认</button>
          <button type="button" class="ghost" @click="confirmReset = false">取消</button>
        </template>
      </div>
      <div class="actions">
        <button v-if="!confirmDelete" type="button" class="ghost danger" @click="confirmDelete = true">删除这条表达</button>
        <template v-else>
          <span>删除后连同复习记录一起移除，无法撤销（备份中的副本不受影响）。</span>
          <button type="button" class="danger" @click="remove">确认删除</button>
          <button type="button" class="ghost" @click="confirmDelete = false">取消</button>
        </template>
      </div>
    </section>
  </template>
  <section v-else-if="entry === null" class="card">
    <h1>找不到这条表达</h1>
    <RouterLink to="/library">回到词库</RouterLink>
  </section>
</template>
