<script setup lang="ts">
import { onMounted, onScopeDispose, ref } from 'vue'
import { isJapaneseLang } from '../data/speech'

type Row = { name: string; lang: string; local: boolean; isDefault: boolean; japanese: boolean }
const synthesis = typeof window.speechSynthesis !== 'undefined' ? window.speechSynthesis : undefined
const rows = ref<Row[]>([])
const checkedAt = ref('')

function read() {
  rows.value = (synthesis?.getVoices() || []).map(voice => ({
    name: voice.name, lang: voice.lang, local: voice.localService, isDefault: voice.default, japanese: isJapaneseLang(voice.lang),
  }))
  checkedAt.value = new Date().toLocaleTimeString()
}

onMounted(() => { read(); synthesis?.addEventListener('voiceschanged', read) })
onScopeDispose(() => synthesis?.removeEventListener('voiceschanged', read))
</script>

<template>
  <details class="voice-diagnostics">
    <summary>语音诊断</summary>
    <p v-if="!synthesis">当前浏览器不支持语音合成。</p>
    <template v-else>
      <p class="muted">浏览器报告 {{ rows.length }} 个语音，其中日语 {{ rows.filter(row => row.japanese).length }} 个（{{ checkedAt }} 读取）。
        安卓 Chrome 只列出系统“首选引擎”提供的语音；数量为 0 时，通常是首选引擎不是“Google 语音服务”，或 Chrome 需要强行停止后重开。</p>
      <ul v-if="rows.length">
        <li v-for="(row, index) in rows" :key="index" :class="{ 'voice-ja': row.japanese }">
          {{ row.name }} · {{ row.lang || '未标语言' }} · {{ row.local ? '本机' : '联网' }}<template v-if="row.isDefault"> · 默认</template>
        </li>
      </ul>
      <button type="button" class="secondary" @click="read">重新读取</button>
    </template>
  </details>
</template>
