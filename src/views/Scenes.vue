<script setup lang="ts">
import SceneMark from '../components/SceneMark.vue'
import { computed, reactive, ref } from 'vue'
import { useRoute } from 'vue-router'
import { db } from '../data/db'
import { sceneMark, deleteScene, groupScenes, saveScene } from '../data/scenes'
import { scenes, stats } from '../store'

const route = useRoute()
const groups = computed(() => groupScenes(scenes.value))
const groupNames = computed(() => [...new Set(scenes.value.map(scene => scene.group))])
const blank = () => ({ id: '', name: '', icon: '', group: groupNames.value[0] ?? '生活', note: '' })
const form = reactive(blank())
const message = ref('')
const confirming = ref('')
const editor = ref<HTMLElement>()

function edit(id: string) {
  const scene = scenes.value.find(item => item.id === id)
  if (!scene) return
  Object.assign(form, { id: scene.id, name: scene.name, icon: scene.icon === '📁' ? '' : sceneMark(scene.icon, scene.name), group: scene.group, note: scene.note })
  message.value = ''
  editor.value?.scrollIntoView({ behavior: 'smooth' })
}
if (typeof route.query.edit === 'string') {
  const target = route.query.edit
  void db.scenes.get(target).then(scene => { if (scene) Object.assign(form, { id: scene.id, name: scene.name, icon: scene.icon === '📁' ? '' : sceneMark(scene.icon, scene.name), group: scene.group, note: scene.note }) })
}

async function submit() {
  message.value = ''
  try {
    const scene = await saveScene({ id: form.id || undefined, name: form.name, icon: form.icon, group: form.group, note: form.note })
    message.value = (form.id ? '已更新「' : '已新建「') + scene.name + '」。'
    Object.assign(form, blank())
  } catch (error) {
    message.value = error instanceof Error ? error.message : '保存失败。'
  }
}

async function remove(id: string) {
  await deleteScene(id)
  confirming.value = ''
  if (form.id === id) Object.assign(form, blank())
}

async function move(id: string, step: number) {
  const list = scenes.value
  const index = list.findIndex(scene => scene.id === id)
  const other = list[index + step]
  if (!other) return
  await db.transaction('rw', db.scenes, async () => {
    await db.scenes.update(id, { order: other.order })
    await db.scenes.update(other.id, { order: list[index].order })
  })
}
</script>

<template>
  <header class="page-head">
    <div>
      <p class="kicker"><RouterLink to="/">场景</RouterLink></p>
      <h1>整理场景</h1>
    </div>
  </header>

  <section ref="editor" class="card">
    <h2>{{ form.id ? '编辑场景' : '新建场景' }}</h2>
    <form class="entry-form" @submit.prevent="submit">
      <div class="inline-fields">
        <label class="field icon-field"><span class="label">标记</span><input v-model="form.icon" maxlength="8" aria-label="标记（一个字，可留空）" :placeholder="[...form.name][0]"></label>
        <label class="field grow"><span class="label">名称</span><input v-model="form.name" maxlength="40" required placeholder="例如：美容院、健身房、客户拜访"></label>
      </div>
      <label class="field">
        <span class="label">分组</span>
        <input v-model="form.group" maxlength="20" list="scene-groups" required placeholder="生活、职场……">
        <datalist id="scene-groups"><option v-for="name in groupNames" :key="name" :value="name" /></datalist>
      </label>
      <label class="field"><span class="label">说明（可选）</span><input v-model="form.note" maxlength="500" placeholder="例如：预约、说明需求、结账"></label>
      <div class="actions">
        <button type="submit" class="primary">{{ form.id ? '保存' : '新建' }}</button>
        <button v-if="form.id" type="button" class="ghost" @click="Object.assign(form, blank())">取消编辑</button>
      </div>
      <p v-if="message" role="status" class="hint">{{ message }}</p>
    </form>
  </section>

  <section v-for="group in groups" :key="group.name" class="card">
    <h2>{{ group.name }}</h2>
    <ul class="scene-admin">
      <li v-for="scene in group.scenes" :key="scene.id">
        <span class="grow"><SceneMark :icon="scene.icon" :name="scene.name" size="sm" />{{ scene.name }} <span class="muted small">{{ stats.get(scene.id)?.total ?? 0 }} 条</span></span>
        <button type="button" class="icon-button" aria-label="上移" @click="move(scene.id, -1)">↑</button>
        <button type="button" class="icon-button" aria-label="下移" @click="move(scene.id, 1)">↓</button>
        <button type="button" class="ghost small" @click="edit(scene.id)">编辑</button>
        <button v-if="confirming !== scene.id" type="button" class="ghost small danger" @click="confirming = scene.id">删除</button>
        <span v-else class="confirm">
          <span class="small">删除场景和它的文章（表达保留）？</span>
          <button type="button" class="small danger" @click="remove(scene.id)">确认</button>
          <button type="button" class="ghost small" @click="confirming = ''">取消</button>
        </span>
      </li>
    </ul>
  </section>
</template>
