<script setup lang="ts">
import { dismissUpdateNotes, installUpdate, justUpdated, updateReady, updating } from '../pwa'
</script>

<template>
  <section v-if="updateReady" class="panel app-update" role="status" aria-labelledby="app-update-title">
    <div>
      <h2 id="app-update-title">发现新版本</h2>
      <p class="muted">新版本已下载。点击更新立即使用；离开应用且没有未保存的输入时，也会自动完成更新。</p>
    </div>
    <button type="button" :disabled="updating" @click="installUpdate">{{ updating ? '正在更新…' : '立即更新' }}</button>
  </section>
  <section v-else-if="justUpdated" class="panel app-update" role="status" aria-labelledby="app-updated-title">
    <div>
      <h2 id="app-updated-title">已升级到新版本</h2>
      <p class="muted">本次更新：{{ justUpdated.title }}</p>
      <ul v-if="justUpdated.items.length"><li v-for="item in justUpdated.items" :key="item">{{ item }}</li></ul>
    </div>
    <button type="button" class="secondary" @click="dismissUpdateNotes">知道了</button>
  </section>
</template>
