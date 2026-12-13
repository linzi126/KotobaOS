<script setup lang="ts">
import { onScopeDispose, ref } from 'vue'
import { liveQuery } from 'dexie'
import { abilityTables, refreshAbilityStage } from '../data/ability'
import { db } from '../data/db'
import { tables } from '../data/model'

const props = defineProps<{ itemId: string }>()
const scene = ref('')
const expression = ref('')
const correction = ref('')
const reflection = ref('')
const successful = ref('')
const saving = ref(false)
const message = ref('')
const rows = ref<(typeof tables.usages)['_output'][]>([])
const subscription = liveQuery(() => db.table('usages').where('itemId').equals(props.itemId).reverse().limit(20).toArray()).subscribe({
  next: value => { rows.value = value },
  error: () => { message.value = '无法读取实际用语记录。' },
})
onScopeDispose(() => subscription.unsubscribe())

async function save() {
  if (saving.value || !expression.value.trim()) return
  saving.value = true
  message.value = ''
  try {
    await db.transaction('rw', ['knowledge', ...abilityTables], async () => {
      if (!await db.knowledge.get(props.itemId)) throw new Error('知识点不存在。')
      await db.table('usages').add(tables.usages.parse({
        id: crypto.randomUUID(), itemId: props.itemId, createdAt: new Date().toISOString(),
        scene: scene.value.trim(), expression: expression.value.trim(),
        successful: successful.value === '' ? null : successful.value === 'yes',
        correction: correction.value.trim(), reflection: reflection.value.trim(),
      }))
      await refreshAbilityStage(props.itemId)
    })
    expression.value = ''
    correction.value = ''
    reflection.value = ''
    successful.value = ''
    message.value = '已保存实际使用记录。'
  } catch { message.value = '保存失败，输入已保留。' }
  finally { saving.value = false }
}
</script>

<template>
  <details class="workflow">
    <summary>实际用语日志</summary>
    <form @submit.prevent="save">
      <fieldset :disabled="saving">
        <label>使用场景<input v-model="scene"></label>
        <label>实际表达<textarea v-model="expression" rows="2" lang="ja" required></textarea></label>
        <label>表达是否成功<select v-model="successful"><option value="">待确认</option><option value="yes">成功</option><option value="no">需要改进</option></select></label>
        <label>纠正或替代表达<input v-model="correction" lang="ja"></label>
        <label>自我评价<input v-model="reflection"></label>
        <button type="submit" :disabled="saving || !expression.trim()">保存使用记录</button>
      </fieldset>
    </form>
    <p v-if="message" role="status">{{ message }}</p>
    <ol v-if="rows.length">
      <li v-for="row in rows" :key="row.id" class="raw-text"><time :datetime="row.createdAt">{{ new Date(row.createdAt).toLocaleDateString() }}</time> {{ row.scene }} · <span lang="ja">{{ row.expression }}</span><p v-if="row.correction || row.reflection">{{ row.correction }} {{ row.reflection }}</p></li>
    </ol>
  </details>
</template>
