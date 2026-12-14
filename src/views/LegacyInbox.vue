<script setup lang="ts">
import { liveQuery } from 'dexie'
import { onUnmounted, shallowRef } from 'vue'
import { useRouter } from 'vue-router'
import { db, type LegacyInbox } from '../data/db'

// 旧版收件箱里尚未整理的原文。原文保持不变，只是逐条转成新版的表达。
const router = useRouter()
const rows = shallowRef<LegacyInbox[]>([])
const subscription = liveQuery(() => db.inbox.filter(row => row.status !== 'filed').sortBy('createdAt')).subscribe(value => { rows.value = value })
onUnmounted(() => subscription.unsubscribe())

async function collect(row: LegacyInbox) {
  try {
    // 放进「自动整理」的输入框，打开收录页后点「整理」即可。
    const current = JSON.parse(localStorage.getItem('kotoba-quick-input') ?? '""') as string
    localStorage.setItem('kotoba-quick-input', JSON.stringify([current.trim(), row.raw.trim()].filter(Boolean).join('\n')))
  } catch { /* 无法写草稿时直接打开空表单 */ }
  await db.inbox.update(row.id, { status: 'filed', updatedAt: new Date().toISOString() })
  await router.push('/add')
}

async function dismiss(row: LegacyInbox) {
  await db.inbox.update(row.id, { status: 'filed', updatedAt: new Date().toISOString() })
}
</script>

<template>
  <header class="page-head">
    <div>
      <p class="kicker"><RouterLink to="/settings">设置</RouterLink></p>
      <h1>旧版收件箱</h1>
    </div>
  </header>
  <p class="hint">这些是旧版里保存了但还没整理的原文。「收录」会把原文放进收录页的输入框，点「整理」后确认即可；「不需要」只是标记为已处理，原文仍保存在本机。</p>
  <p v-if="!rows.length" class="empty">没有待整理的原文了。</p>
  <ul class="entry-list">
    <li v-for="row in rows" :key="row.id" class="entry-row">
      <span class="grow"><span class="entry-text" lang="ja">{{ row.raw }}</span><span v-if="row.source" class="muted small"> · {{ row.source }}</span></span>
      <button type="button" class="small" @click="collect(row)">收录</button>
      <button type="button" class="ghost small" @click="dismiss(row)">不需要</button>
    </li>
  </ul>
</template>
