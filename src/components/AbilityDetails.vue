<script setup lang="ts">
import { ref, watchEffect } from 'vue'
import { liveQuery } from 'dexie'
import { abilityEvidence } from '../data/ability'

const props = defineProps<{ itemId: string }>()
const open = ref(false)
const result = ref<Awaited<ReturnType<typeof abilityEvidence>>>()
const failed = ref(false)
watchEffect(onCleanup => {
  const id = props.itemId
  if (!open.value) return
  const sub = liveQuery(() => abilityEvidence(id)).subscribe({
    next: value => { result.value = value; failed.value = false },
    error: () => { failed.value = true },
  })
  onCleanup(() => sub.unsubscribe())
})
</script>

<template>
  <details class="workflow" @toggle="open = ($event.currentTarget as HTMLDetailsElement).open">
    <summary>掌握度证据</summary>
    <p v-if="failed" role="alert">无法读取掌握度证据。</p>
    <template v-else-if="result">
      <p>当前证据对应 L{{ result.stage }}。每项显示最近最多 5 次已评估结果，实际使用来自使用日志。</p>
      <dl>
        <div v-for="row in result.rows" :key="row.key">
          <dt>{{ row.label }}</dt><dd>{{ row.recent.length ? row.positive + ' / ' + row.recent.length : '未评估' }}</dd>
        </div>
      </dl>
    </template>
    <p v-else>读取中…</p>
  </details>
</template>
