import { defineStore } from 'pinia'
import { computed, onScopeDispose, ref } from 'vue'
import { liveQuery } from 'dexie'
import { db } from './data/db'

export const useDashboard = defineStore('dashboard', () => {
  const counts = ref<{ inbox: number; knowledge: number; due: number }>()
  const failed = ref(false)
  const subscription = liveQuery(async () => {
    return db.transaction('r', db.inbox, db.knowledge, db.table('cards'), async () => ({
      inbox: await db.inbox.where('status').notEqual('filed').count(),
      knowledge: await db.knowledge.count(),
      due: await db.table('cards').where('due').belowOrEqual(new Date().toISOString()).count(),
    }))
  }).subscribe({
    next: value => { counts.value = value },
    error: () => { failed.value = true },
  })
  onScopeDispose(() => subscription.unsubscribe())
  return { counts, loading: computed(() => !counts.value && !failed.value), failed }
})
