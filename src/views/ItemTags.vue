<script setup lang="ts">
import { liveQuery } from 'dexie'
import { computed, onScopeDispose, ref } from 'vue'
import { db } from '../data/db'
import type { Tag } from '../data/organize'
import { assignTag, listTags, mergeCustomTag, saveCustomTag } from '../data/tags'

const props = defineProps<{ itemId: string; meanings: { id: string; zh: string; ja: string; en?: string }[] }>()
const dimensions = { scene: '场景', domain: '领域', register: '风格', structure: '结构', priority: '优先级', source: '来源' }
const dimension = ref<keyof typeof dimensions>('scene')
const tags = ref<Tag[]>([])
const links = ref<{ id: string; tagId: string; meaningId: string | null }[]>([])
const target = ref('')
const meaning = ref('')
const editId = ref('')
const mergeTarget = ref('')
const label = ref('')
const parentId = ref('')
const message = ref('')
const busy = ref(false)
const selected = computed(() => links.value.filter(link => (link.meaningId || '') === meaning.value))
const parents = computed(() => tags.value.filter(tag => tag.dimension === dimension.value && tag.id !== editId.value))
const sub = liveQuery(async () => ({
  tags: await listTags(),
  links: await db.table<{ id: string; tagId: string; meaningId: string | null }>('knowledgeTags').where('itemId').equals(props.itemId).toArray(),
})).subscribe({
  next: value => { tags.value = value.tags; links.value = value.links },
  error: () => { message.value = '无法读取标签。' },
})
onScopeDispose(() => sub.unsubscribe())

function tagLabel(id: string) {
  const tag = tags.value.find(row => row.id === id)
  if (!tag) return id
  const parent = tags.value.find(row => row.id === tag.parentId)
  return parent ? parent.label + ' / ' + tag.label : tag.label
}

function edit() {
  mergeTarget.value = ''
  const tag = tags.value.find(row => row.id === editId.value)
  label.value = tag?.label || ''
  if (tag) dimension.value = tag.dimension as keyof typeof dimensions
  parentId.value = tag?.parentId || ''
}

async function run(operation: () => Promise<void>, success: string) {
  if (busy.value) return
  busy.value = true
  message.value = ''
  try { await operation(); message.value = success }
  catch (error) { message.value = error instanceof Error ? error.message : '标签保存失败。' }
  finally { busy.value = false }
}

function saveLabel() {
  return run(async () => {
    const id = await saveCustomTag({ id: editId.value || undefined, label: label.value, dimension: dimension.value, parentId: parentId.value || null })
    target.value = id
    editId.value = ''
    edit()
  }, '已保存自定义标签。')
}

function merge() {
  if (!window.confirm('将词条和词义的标签关联转移到目标标签，并把原名称保留为同义名称？')) return
  return run(async () => {
    await mergeCustomTag(editId.value, mergeTarget.value)
    target.value = mergeTarget.value
    editId.value = ''
    edit()
  }, '已合并标签。')
}

function changeTag(id: string, attach: boolean) {
  return run(() => assignTag(props.itemId, id, meaning.value || null, attach), attach ? '已添加标签。' : '已移除标签关联。')
}
</script>

<template>
  <details class="workflow">
    <summary>管理知识标签</summary>
    <label>应用到<select v-model="meaning"><option value="">整个知识点</option><option v-for="row in meanings" :key="row.id" :value="row.id">{{ row.zh || row.ja || row.en }}</option></select></label>
    <div v-if="selected.length" class="scene-picker">
      <button v-for="link in selected" :key="link.id" type="button" class="secondary"
        :disabled="busy" @click="changeTag(link.tagId, false)">移除 {{ tagLabel(link.tagId) }}</button>
    </div>
    <form @submit.prevent="changeTag(target, true)">
      <label>选择标签<select v-model="target"><option value="">请选择</option><option v-for="tag in tags" :key="tag.id" :value="tag.id">{{ tagLabel(tag.id) }}</option></select></label>
      <button :disabled="busy || !target">添加标签</button>
    </form>
    <details class="workflow">
      <summary>新建或编辑自定义标签</summary>
      <form @submit.prevent="saveLabel">
        <label>编辑标签<select v-model="editId" @change="edit"><option value="">新建标签</option><option v-for="tag in tags.filter(row => row.id.startsWith('custom:'))" :key="tag.id" :value="tag.id">{{ tag.label }}</option></select></label>
        <div class="form-grid">
          <label>标签名称<input v-model="label" maxlength="80" required></label>
          <label>维度<select v-model="dimension" :disabled="Boolean(editId)" @change="parentId = ''"><option v-for="(text, key) in dimensions" :key="key" :value="key">{{ text }}</option></select></label>
          <label>父标签<select v-model="parentId"><option value="">无</option><option v-for="tag in parents" :key="tag.id" :value="tag.id">{{ tagLabel(tag.id) }}</option></select></label>
        </div>
        <button :disabled="busy || !label.trim()">保存自定义标签</button>
      </form>
      <form v-if="editId" @submit.prevent="merge">
        <label>合并到<select v-model="mergeTarget"><option value="">请选择目标标签</option><option v-for="tag in parents" :key="tag.id" :value="tag.id">{{ tagLabel(tag.id) }}</option></select></label>
        <button class="secondary" :disabled="busy || !mergeTarget">合并标签</button>
      </form>
    </details>
    <p v-if="message" role="status">{{ message }}</p>
  </details>
</template>
