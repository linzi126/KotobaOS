<script setup lang="ts">
import { onMounted, onScopeDispose, ref } from 'vue'
import { isJapaneseLang } from '../data/speech'
import { cachedEngineFiles, checkEngineCache, engineFileCount, offlineDiagnostics, offlineState, speakOffline, unlockAudio } from '../tts/offline-speech'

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

const testing = ref(false)
const testResult = ref('')
const methodLabels = { '': '—', audio: '音频播放器', webaudio: 'Web Audio' }

// 不经过听写流程，直接合成并播放一句，便于在手机上定位哪一步失败。
async function testOffline() {
  if (testing.value) return
  unlockAudio()
  testing.value = true
  testResult.value = ''
  let started = false
  try {
    await speakOffline('こんにちは、日本語の練習です。', 1, () => { started = true }, () => true)
    testResult.value = started ? '已播放。若仍听不到声音，请检查手机媒体音量和蓝牙耳机。' : '没有开始播放。'
  } catch (error) {
    testResult.value = '失败：' + (error instanceof Error ? error.message : String(error))
  } finally { testing.value = false }
}

onMounted(() => { read(); void checkEngineCache(); synthesis?.addEventListener('voiceschanged', read) })
onScopeDispose(() => synthesis?.removeEventListener('voiceschanged', read))
</script>

<template>
  <details class="voice-diagnostics">
    <summary>语音诊断</summary>
    <section class="offline-diagnostics" aria-label="离线引擎诊断">
      <button type="button" class="secondary" :disabled="testing" @click="testOffline">{{ testing ? '正在测试…' : '测试离线发音' }}</button>
      <p v-if="testResult" role="status">{{ testResult }}</p>
      <ul class="muted">
        <li>离线引擎：{{ { idle: '未加载', loading: '加载中', ready: '已就绪', error: '加载失败' }[offlineState] }} · 本机缓存 {{ cachedEngineFiles ?? '—' }}/{{ engineFileCount }} 个文件{{ cachedEngineFiles === engineFileCount ? '（不再耗流量）' : '' }}</li>
        <li>最近一步：{{ offlineDiagnostics.step || '—' }}<template v-if="offlineDiagnostics.error">（{{ offlineDiagnostics.error }}）</template></li>
        <li>合成：{{ offlineDiagnostics.seconds }} 秒音频，原始音量峰值 {{ offlineDiagnostics.peak }}，放大后 {{ offlineDiagnostics.playPeak }}，耗时 {{ offlineDiagnostics.synthMs }} 毫秒</li>
        <li>播放方式：{{ methodLabels[offlineDiagnostics.method] }} · Web Audio 状态：{{ offlineDiagnostics.contextState || '—' }}</li>
      </ul>
    </section>
    <p v-if="!synthesis">当前浏览器不支持系统语音合成。</p>
    <template v-else>
      <p class="muted">浏览器报告 {{ rows.length }} 个语音，其中日语 {{ rows.filter(row => row.japanese).length }} 个（{{ checkedAt }} 读取）。
        安卓 Chrome 只列出系统“首选引擎”提供的语音。日语为 0 个时，请在“日语语音”里选“内置离线日语引擎”（默认已选），它不依赖手机的朗读设置。</p>
      <ul v-if="rows.length">
        <li v-for="(row, index) in rows" :key="index" :class="{ 'voice-ja': row.japanese }">
          {{ row.name }} · {{ row.lang || '未标语言' }} · {{ row.local ? '本机' : '联网' }}<template v-if="row.isDefault"> · 默认</template>
        </li>
      </ul>
      <button type="button" class="secondary" @click="read">重新读取</button>
    </template>
  </details>
</template>
