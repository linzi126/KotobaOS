<script setup lang="ts">
import { ref, watchEffect } from 'vue'
import { liveQuery } from 'dexie'
import { db } from '../data/db'
import type { KnowledgeItem } from '../data/model'
import { addRelation, relationKinds, type RelationKind } from '../data/relations'

const props = defineProps<{ itemId: string }>()
const open = ref(false)
const query = ref('')
const links = ref<{ id: string; target: KnowledgeItem; label: string; outgoing: boolean }[]>([])
const options = ref<KnowledgeItem[]>([])
const selected = ref('')
const kind = ref<RelationKind>('近义词')
const message = ref('')
const busy = ref(false)

watchEffect(onCleanup => {
  if (!open.value) return
  const itemId = props.itemId
  const sub = liveQuery(async () => {
    const table = db.table('relations')
    const [outgoing, incoming] = await Promise.all([
      table.where('itemId').equals(itemId).toArray(),
      table.where('targetId').equals(itemId).toArray(),
    ])
    const refs = outgoing.map(link => ({ id: link.id, targetId: link.targetId, label: link.kind, outgoing: true }))
      .concat(incoming.map(link => ({ id: link.id, targetId: link.itemId, label: link.kind, outgoing: false })))
    const records = await db.knowledge.bulkGet(refs.map(link => link.targetId))
    return refs.flatMap((link, index) => records[index] ? [{ ...link, target: records[index]! }] : [])
  }).subscribe({ next: value => { links.value = value }, error: () => { message.value = '无法读取知识关联。' } })
  onCleanup(() => sub.unsubscribe())
})

watchEffect(onCleanup => {
  const text = query.value.trim()
  selected.value = ''
  options.value = []
  if (!open.value || !text) return
  const itemId = props.itemId
  const sub = liveQuery(() => db.knowledge.where('expression').startsWith(text)
    .filter(row => row.id !== itemId).limit(20).toArray()).subscribe({
    next: value => { options.value = value },
    error: () => { message.value = '无法查询关联目标。' },
  })
  onCleanup(() => sub.unsubscribe())
})

async function save() {
  if (!selected.value || busy.value) return
  busy.value = true
  try {
    await addRelation(props.itemId, selected.value, kind.value)
    message.value = '已保存知识关联。'
  } catch (error) { message.value = error instanceof Error ? error.message : '保存关联失败。' }
  finally { busy.value = false }
}

async function detach(id: string) {
  if (busy.value || !window.confirm('移除这个知识关联？')) return
  busy.value = true
  try { await db.table('relations').where('id').equals(id).filter(row => row.itemId === props.itemId).delete() }
  catch { message.value = '移除关联失败。' }
  finally { busy.value = false }
}
</script>

<template>
  <details class="workflow" @toggle="open = ($event.currentTarget as HTMLDetailsElement).open">
    <summary>知识关联</summary>
    <ul v-if="links.length">
      <li v-for="link in links" :key="link.id">
        <RouterLink :to="{ path: '/library', query: { item: link.target.id } }"><span lang="ja">{{ link.target.expression }}</span></RouterLink>
        · {{ link.label }}{{ link.outgoing ? '' : '（来自该词条）' }}
        <button v-if="link.outgoing" type="button" class="secondary" :disabled="busy" @click="detach(link.id)">移除关联</button>
      </li>
    </ul>
    <form @submit.prevent="save">
      <label>搜索关联日语表达<input v-model="query" lang="ja"></label>
      <div class="form-grid">
        <label>关联词条<select v-model="selected">
          <option value="">请选择</option>
          <option v-for="row in options" :key="row.id" :value="row.id">{{ row.expression }} · {{ row.kana || row.zh || row.ja }}</option>
        </select></label>
        <label>关系类型<select v-model="kind"><option v-for="label in relationKinds" :key="label">{{ label }}</option></select></label>
      </div>
      <button :disabled="busy || !selected">保存知识关联</button>
    </form>
    <p v-if="message" role="status">{{ message }}</p>
  </details>
</template>
