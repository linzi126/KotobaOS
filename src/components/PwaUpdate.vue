<script setup lang="ts">
import { onMounted } from 'vue'
import { applyUpdate, autoUpdate, startUpdates, updateApplying, updateAvailable, updateBannerHidden, updateMessage } from '../pwa'

onMounted(startUpdates)
</script>

<template>
  <section v-if="updateAvailable && !updateBannerHidden" class="panel update-panel" aria-labelledby="pwa-update-title">
    <div>
      <h2 id="pwa-update-title">新版已就绪</h2>
      <p class="muted">保存正在编辑的内容，再刷新应用。<template v-if="autoUpdate">离开应用且没有未保存的输入时，会自动完成更新。</template></p>
      <p v-if="updateMessage" role="status">{{ updateMessage }}</p>
    </div>
    <div class="page-actions">
      <button type="button" :disabled="updateApplying" @click="applyUpdate">{{ updateApplying ? '正在更新…' : '更新并刷新' }}</button>
      <button type="button" class="secondary" :disabled="updateApplying" @click="updateBannerHidden = true">稍后</button>
    </div>
  </section>
</template>
<style scoped>
.update-panel {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: .5rem 1rem;
  margin-bottom: 1rem;
}
.update-panel button { margin-top: 0; }
</style>
