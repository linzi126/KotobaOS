import { defineStore } from 'pinia'
import { computed, onScopeDispose, ref } from 'vue'
import { liveQuery } from 'dexie'
import { db } from './data/db'

export const useDashboard = defineStore('dashboard', () => {
  const counts = ref<{ inbox: number; knowledge: number; due: number; fresh: number }>()
  const failed = ref(false)
  const observable = liveQuery(async () => {
    const now = new Date().toISOString()
    return db.transaction('r', db.inbox, db.knowledge, db.table('cards'), async () => {
      const statusCounts = await Promise.all([0, 1, 2, 3].map(state =>
        db.table('cards').where('[mode+state.state+due]').between(['recall', state, ''], ['recall', state, now], true, true).count()))
      return {
        inbox: await db.inbox.where('status').notEqual('filed').count(),
        knowledge: await db.knowledge.count(),
        due: statusCounts.slice(1).reduce((sum, count) => sum + count, 0),
        fresh: statusCounts[0],
      }
    })
  })
  const subscribe = () => observable.subscribe({
    next: value => { counts.value = value; failed.value = false },
    error: () => { failed.value = true },
  })
  let subscription = subscribe()
  function refresh() {
    subscription.unsubscribe()
    subscription = subscribe()
  }
  onScopeDispose(() => subscription.unsubscribe())
  return { counts, loading: computed(() => !counts.value && !failed.value), failed, refresh }
})
