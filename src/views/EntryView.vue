<script setup lang="ts">
import RelatedWords from '../components/RelatedWords.vue'
import { liveQuery } from 'dexie'
import { computed, onUnmounted, ref, shallowRef } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import EntryForm from '../components/EntryForm.vue'
import { db } from '../data/db'
import { deleteEntry, patchEntry, resetProgress, updateEntry, type FormValue } from '../data/entries'
import type { Entry, ReviewLog } from '../data/schema'
import { mastery, masteryLabels, ratings } from '../data/srs'

const route = useRoute()
const router = useRouter()
const id = String(route.params.id)
const entry = shallowRef<Entry | null>()
const history = shallowRef<ReviewLog[]>([])
const message = ref('')
const busy = ref(false)
const confirmDelete = ref(false)
const confirmReset = ref(false)
const formKey = ref(0)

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
        <p class="kicker"><RouterLink to="/library">词库</RouterLink></p>
        <h1 lang="ja">{{ entry.text }}</h1>
      </div>
      <button type="button" class="ghost" :aria-pressed="entry.starred" @click="toggleStar">{{ entry.starred ? '★ 已收藏' : '☆ 收藏' }}</button>
    </header>
    <p v-if="message" class="notice" role="status">{{ message }}</p>

    <section class="card">
      <EntryForm :key="formKey" :initial="initial" :editing-id="id" submit-label="保存修改" :busy="busy" @save="save" />
    </section>

    <RelatedWords :entry="entry" />

    <section class="card" aria-labelledby="progress-title">
      <h2 id="progress-title">记忆进度</h2>
      <dl class="facts">
        <div><dt>掌握程度</dt><dd><i :class="'dot m-' + mastery(entry.card)"></i>{{ masteryLabels[mastery(entry.card)] }}</dd></div>
        <div><dt>下次复习</dt><dd>{{ entry.card.state === 0 ? '尚未开始' : time.format(new Date(entry.due)) }}</dd></div>
        <div><dt>记忆稳定性</dt><dd>{{ entry.card.state === 0 ? '—' : entry.card.stability.toFixed(1) + ' 天' }}</dd></div>
        <div><dt>复习 / 遗忘</dt><dd>{{ entry.card.reps }} 次 / {{ entry.card.lapses }} 次</dd></div>
        <div><dt>收录时间</dt><dd>{{ time.format(new Date(entry.createdAt)) }}</dd></div>
      </dl>
      <details v-if="history.length">
        <summary>复习记录（{{ history.length }}）</summary>
        <ul class="plain-list">
          <li v-for="log in history" :key="log.id">{{ time.format(new Date(log.createdAt)) }} · {{ modeLabels[log.mode] }} · {{ ratingLabel(log.rating) }}</li>
        </ul>
      </details>
    </section>

    <section class="card danger-zone" aria-labelledby="danger-title">
      <h2 id="danger-title">其他操作</h2>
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
