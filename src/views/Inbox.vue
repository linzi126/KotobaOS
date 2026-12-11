<script setup lang="ts">
import { ref, watchEffect } from 'vue'
import { liveQuery } from 'dexie'
import { db } from '../data/db'
import type { Inbox } from '../data/model'

const page = ref(0)
const pageSize = 30
const result = ref<{ entries: Inbox[]; total: number }>()
const failed = ref(false)
const status: Record<Inbox['status'], string> = {
  pending: '待整理', processing: '整理中', review: '待确认', filed: '已入库', failed: '处理失败',
}
watchEffect(onCleanup => {
  const offset = page.value * pageSize
  const subscription = liveQuery(() => db.transaction('r', db.inbox, async () => ({
    entries: await db.inbox.orderBy('createdAt').reverse().offset(offset).limit(pageSize).toArray(),
    total: await db.inbox.count(),
  }))).subscribe({
    next: value => { result.value = value; failed.value = false },
    error: () => { failed.value = true },
  })
  onCleanup(() => subscription.unsubscribe())
})
</script>

<template>
  <div class="page-heading"><h1>收件箱</h1><p class="muted">已保存的日语原文和出处。</p></div>
  <RouterLink class="action-link" to="/">收录新内容</RouterLink>
  <p v-if="failed" role="alert">无法读取收件箱。</p>
  <p v-else-if="!result">读取中…</p>
  <p v-else-if="!result.total" class="panel inbox-row">收件箱为空。可先保存一条日语内容。</p>
  <template v-else>
    <article v-for="entry of result.entries" :key="entry.id" class="panel inbox-row">
      <div class="metadata"><span>{{ status[entry.status] }}</span><time :datetime="entry.createdAt">{{ new Date(entry.createdAt).toLocaleString() }}</time></div>
      <p lang="ja" class="raw-text">{{ entry.raw }}</p>
      <p v-if="entry.source" class="muted">{{ entry.source }}</p>
    </article>
    <div v-if="result.total > pageSize" class="pager">
      <button class="secondary" type="button" :disabled="page === 0" @click="page--">上一页</button>
      <span>第 {{ page + 1 }} 页 / 共 {{ Math.ceil(result.total / pageSize) }} 页</span>
      <button class="secondary" type="button" :disabled="(page + 1) * pageSize >= result.total" @click="page++">下一页</button>
    </div>
  </template>
</template>
