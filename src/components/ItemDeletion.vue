<script setup lang="ts">
import { ref } from 'vue'
import { deleteKnowledge } from '../data/delete-knowledge'

const props = defineProps<{ itemId: string; expression: string }>()
const emit = defineEmits<{ deleted: [] }>()
const confirming = ref(false)
const confirmation = ref('')
const busy = ref(false)
const error = ref('')

async function remove() {
  if (busy.value || !confirming.value || confirmation.value !== '删除') return
  if (!window.confirm('确定删除这个知识点及其关联学习记录？')) return
  busy.value = true
  error.value = ''
  try {
    await deleteKnowledge(props.itemId, confirmation.value)
    emit('deleted')
  } catch (reason) { error.value = reason instanceof Error ? reason.message : '删除失败，原数据仍保留。' }
  finally { busy.value = false }
}
</script>

<template>
  <details class="workflow">
    <summary>删除知识点</summary>
    <p>删除「<span lang="ja">{{ expression }}</span>」会同时移除它的学习卡片、错题、用语及关联记录。收件箱原文仍可查阅。</p>
    <p><RouterLink to="/backup">先导出备份</RouterLink></p>
    <button v-if="!confirming" class="secondary" type="button" @click="confirming = true">准备删除</button>
    <form v-else @submit.prevent="remove">
      <label>输入「删除」确认<input v-model="confirmation" :disabled="busy"></label>
      <button :disabled="busy || confirmation !== '删除'">删除词条及学习记录</button>
      <button class="secondary" type="button" :disabled="busy" @click="confirming = false; confirmation = ''">取消删除</button>
    </form>
    <p v-if="error" role="alert">{{ error }}</p>
  </details>
</template>
