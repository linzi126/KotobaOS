<script setup lang="ts">
import { dismissUpdateNotes, justUpdated } from '../pwa'
</script>

<template>
  <section v-if="justUpdated" class="panel app-update" role="status" aria-labelledby="app-updated-title">
    <div>
      <h2 id="app-updated-title">已升级到新版本</h2>
      <p class="muted">本次更新：{{ justUpdated.title }}</p>
      <ul v-if="justUpdated.items.length"><li v-for="item in justUpdated.items" :key="item">{{ item }}</li></ul>
    </div>
    <button type="button" class="secondary" @click="dismissUpdateNotes">知道了</button>
  </section>
</template>
