<script setup lang="ts">
import { ref, watch } from 'vue'

// 复制提示词到 AI 聊天，再把回复粘贴回来。回复先存到本机，刷新也不会丢。
const props = defineProps<{ prompt: string; count: number; storageKey: string; applyLabel?: string; busy?: boolean; compact?: boolean }>()
const emit = defineEmits<{ apply: [reply: string, done: () => void] }>()

const reply = ref(read())
const copied = ref('')
const showPrompt = ref(false)
watch(reply, value => { try { localStorage.setItem(props.storageKey, value) } catch { /* 只在本页有效 */ } })
function read() { try { return localStorage.getItem(props.storageKey) ?? '' } catch { return '' } }

async function copy() {
  try {
    await navigator.clipboard.writeText(props.prompt)
    copied.value = `已复制 ${props.count} 条的提示词。打开 Claude、ChatGPT、Kimi 或豆包，粘贴发送，再把它的整段回复复制回来。`
  } catch {
    showPrompt.value = true
    copied.value = '浏览器不允许自动复制，请在下面的框里长按全选后复制。'
  }
}
function apply() {
  emit('apply', reply.value, () => { reply.value = '' })
}
</script>

<template>
  <section :class="compact ? 'chat-ai compact' : 'card chat-ai'" aria-label="用 AI 聊天补全">
    <h2 v-if="!compact">用 AI 聊天补全</h2>
    <ol class="chat-steps">
      <li>
        <button type="button" class="ghost" :disabled="!count" @click="copy">📋 复制提示词（{{ count }} 条）</button>
        <button type="button" class="link" @click="showPrompt = !showPrompt">{{ showPrompt ? '收起' : '查看提示词' }}</button>
      </li>
      <li>粘贴到 <a href="https://claude.ai/new" target="_blank" rel="noopener noreferrer">Claude</a>、<a href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer">ChatGPT</a> 等 AI 聊天里发送。</li>
      <li>
        <label class="field">
          <span class="label">把 AI 的回复粘贴到这里</span>
          <textarea v-model="reply" rows="3" spellcheck="false" autocomplete="off" placeholder='```json {"items":[…]} ```'></textarea>
        </label>
        <button type="button" class="primary" :disabled="busy || !reply.trim()" @click="apply">{{ applyLabel ?? '填入' }}</button>
      </li>
    </ol>
    <p v-if="copied" class="hint" role="status">{{ copied }}</p>
    <label v-if="showPrompt" class="field">
      <span class="label">提示词</span>
      <textarea :value="prompt" rows="8" readonly @focus="($event.target as HTMLTextAreaElement).select()"></textarea>
    </label>
    <p class="hint">应用不会联网发送任何内容，复制和粘贴都由你自己完成。</p>
  </section>
</template>
