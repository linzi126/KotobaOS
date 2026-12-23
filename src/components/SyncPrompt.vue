<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { dismissPrompt, runSync, syncPrompt, syncStatus } from '../sync-runner'

// 复习、演练和收录时不打断，离开这些页面再提示。设置页自己显示同步状态。
const route = useRoute()
const visible = computed(() => syncPrompt.value && !/^\/(review|dictation|listen|drill|add|settings)/u.test(route.path))
</script>

<template>
  <section v-if="visible && syncPrompt" class="card banner sync-prompt" role="status" aria-label="同步提示">
    <div class="grow">
      <h2>{{ syncPrompt.title }}</h2>
      <p v-if="syncStatus.state === 'error' && !syncPrompt.expired" class="miss" role="alert">{{ syncStatus.message }}</p>
      <p v-else class="muted">{{ syncPrompt.text }}</p>
    </div>
    <div class="actions">
      <RouterLink v-if="syncPrompt.expired" class="button primary" to="/settings#sync">重新连接</RouterLink>
      <button v-else type="button" class="primary" :disabled="syncStatus.state === 'syncing'" @click="runSync">{{ syncStatus.state === 'syncing' ? '正在同步…' : syncStatus.state === 'error' ? '重试' : syncPrompt.action }}</button>
      <button type="button" class="ghost" @click="dismissPrompt">稍后</button>
    </div>
  </section>
</template>
