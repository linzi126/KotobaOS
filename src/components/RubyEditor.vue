<script setup lang="ts">
import { ref } from 'vue'
import type { KnowledgeItem, RubyPart } from '../data/model'
import { suggestRuby } from '../data/morphology'
import { rubyFor, saveRuby } from '../data/ruby'

const props = defineProps<{ item: KnowledgeItem; text: string }>()
const emit = defineEmits<{ saved: [item: KnowledgeItem] }>()
const parts = ref<RubyPart[]>()
const busy = ref(false)
const status = ref('')

function edit() {
  if (parts.value) return
  const existing = rubyFor(props.item, props.text)
  parts.value = (existing.length ? existing : [{ text: props.text, reading: '' }]).map(part => ({ ...part }))
}

async function generate() {
  if (busy.value) return
  status.value = ''
  busy.value = true
  try {
    parts.value = await suggestRuby(props.text)
    status.value = '已生成候选读音，请确认后保存。'
  } catch {
    status.value = '自动注音失败，可以继续手动填写。'
  } finally { busy.value = false }
}

async function save() {
  if (!parts.value || busy.value) return
  busy.value = true
  try {
    emit('saved', await saveRuby(props.item.id, props.text, parts.value))
    status.value = '已保存振假名。'
  } catch (error) { status.value = error instanceof Error ? error.message : '注音保存失败。' }
  finally { busy.value = false }
}
</script>

<template>
  <details class="ruby-edit" @toggle="edit">
    <summary>校正振假名</summary>
    <form v-if="parts" @submit.prevent="save">
      <button class="secondary" type="button" :disabled="busy || text.length > 2000" @click="generate">生成注音候选</button>
      <label v-for="(part, index) in parts" :key="index"><span lang="ja">{{ part.text }}</span> 的读音
        <input v-model="part.reading" lang="ja" :disabled="busy">
      </label>
      <button :disabled="busy">保存振假名</button>
      <p v-if="status" role="status">{{ status }}</p>
    </form>
  </details>
</template>
