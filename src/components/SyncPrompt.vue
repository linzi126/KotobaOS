<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import { syncConfig, syncStatus } from '../sync-runner'

// 同步都在后台自动进行，只有令牌失效需要用户处理时才提示。复习、演练和收录时不打断，设置页自己显示。
const route = useRoute()
const dismissed = ref(false)
const visible = computed(() => syncConfig.value && syncStatus.expired && !dismissed.value && !/^\/(review|dictation|listen|drill|add|settings)/u.test(route.path))
</script>

<template>
  <section v-if="visible" class="card banner sync-prompt" role="status" aria-label="同步提示">
    <div class="grow">
      <h2>GitHub 令牌已失效</h2>
      <p class="muted">换一个新令牌就能继续同步，本机数据不受影响。</p>
    </div>
    <div class="actions">
      <RouterLink class="button primary" to="/settings#sync">重新连接</RouterLink>
      <button type="button" class="ghost" @click="dismissed = true">稍后</button>
    </div>
  </section>
</template>
