<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { renderSVG } from 'uqr'
import { formatTime } from '../data/app-update'
import { clearSync, configFromInput, syncLink, syncRepo, undoLastSync, type SyncConfig } from '../data/sync'
import { connectSync, disconnectSync, runSync, setSilentSync, syncConfig, syncStatus } from '../sync-runner'

const input = ref('')
const incoming = ref<SyncConfig>()
const busy = ref(false)
const error = ref('')
const message = ref('')
const tokenUrl = 'https://github.com/settings/personal-access-tokens/new?name=kotobacho&description=kotobacho&contents=write&expires_in=365'

// 从同步链接打开：先把令牌从地址栏去掉，再请用户点一下确认。
const route = useRoute()
const router = useRouter()
if (typeof route.query.sync === 'string') {
  incoming.value = configFromInput('sync=' + route.query.sync)
  if (!incoming.value) error.value = '同步链接无效或不完整，请在已连接的手机上重新复制。'
  void router.replace({ path: '/settings', query: {} })
  onMounted(() => document.getElementById('sync')?.scrollIntoView({ block: 'start' }))
}

async function connect(config = configFromInput(input.value)) {
  error.value = ''
  message.value = ''
  if (!config) { error.value = '请粘贴 github_pat_ 开头的令牌，或在另一台手机上复制的同步链接。'; return }
  busy.value = true
  try {
    await connectSync(config)
    input.value = ''
    incoming.value = undefined
  } catch (cause) { error.value = cause instanceof Error ? cause.message : '连接失败，请重试。' }
  finally { busy.value = false }
}
async function disconnect() {
  busy.value = true
  try { await disconnectSync(); await clearSync(); showLink.value = false }
  finally { busy.value = false }
}
async function undo() { message.value = await undoLastSync() ? '已撤销上次拉取的改动。' : '没有可撤销的同步。' }

// 连接新手机：二维码和链接里带着令牌。
const showLink = ref(false)
const link = computed(() => showLink.value && syncConfig.value ? syncLink(syncConfig.value, location.href) : '')
const qr = computed(() => link.value ? renderSVG(link.value, { border: 2 }) : '')
const copied = ref(false)
async function copyLink() {
  try { await navigator.clipboard.writeText(link.value); copied.value = true }
  catch { message.value = '浏览器不允许自动复制，请扫二维码。' }
}
</script>

<template>
  <section id="sync" class="card" aria-labelledby="sync-title">
    <h2 id="sync-title">GitHub 同步</h2>

    <div v-if="incoming" role="region" aria-label="从同步链接连接">
      <p>把 GitHub 上的词库同步到这台手机？这台手机上已有的内容会合并，不会丢。</p>
      <div class="actions">
        <button type="button" class="primary" :disabled="busy" @click="connect(incoming)">{{ busy ? '正在同步…' : '开始同步' }}</button>
        <button type="button" class="ghost" :disabled="busy" @click="incoming = undefined">不用了</button>
      </div>
    </div>

    <template v-else-if="syncConfig && !syncStatus.expired">
      <p class="sync-status" :class="syncStatus.state" role="status">
        <span class="dot" aria-hidden="true"></span>
        {{ syncStatus.state === 'syncing' ? '正在同步…' : syncStatus.message || '已连接。' }}
        <small v-if="syncStatus.at" class="muted">{{ formatTime(syncStatus.at) }}</small>
      </p>
      <div class="actions">
        <button type="button" class="primary" :disabled="busy || syncStatus.state === 'syncing'" @click="runSync">立即同步</button>
        <button type="button" class="ghost" :aria-expanded="showLink" @click="showLink = !showLink">连接新手机</button>
      </div>
      <div v-if="showLink" class="sync-share">
        <p>用新手机的相机扫码，点「开始同步」就好。也可以复制链接，在新手机应用的这个位置粘贴。</p>
        <!-- eslint-disable-next-line vue/no-v-html -- 二维码 SVG 由本地库生成 -->
        <div class="sync-qr" role="img" aria-label="同步链接二维码" v-html="qr"></div>
        <div class="actions"><button type="button" class="ghost" @click="copyLink">{{ copied ? '已复制同步链接' : '复制同步链接' }}</button></div>
        <p class="hint">里面带着你的令牌，只给自己的手机用，不要发给别人。</p>
      </div>
      <label class="check"><input type="checkbox" :checked="syncConfig.silent" @change="setSilentSync(($event.target as HTMLInputElement).checked)"> 有变化时直接同步，不再提示</label>
      <details>
        <summary>更多</summary>
        <div class="actions">
          <a class="button ghost" :href="`https://github.com/${syncRepo}`" target="_blank" rel="noopener">在 GitHub 查看</a>
          <button type="button" class="ghost" @click="undo">撤销上次拉取的改动</button>
          <button type="button" class="ghost danger" :disabled="busy" @click="disconnect">断开这台手机</button>
        </div>
        <p class="hint">断开后，这台手机和 GitHub 上的数据都会保留。</p>
      </details>
    </template>

    <form v-else @submit.prevent="connect()">
      <p>{{ syncStatus.expired ? '令牌已失效，换一个新的就能继续同步。' : '词库保存到你的私有仓库，每台手机只连接一次。' }}</p>
      <label class="field">
        <span class="label">访问令牌，或另一台手机的同步链接</span>
        <input v-model.trim="input" type="password" autocomplete="off" spellcheck="false" placeholder="github_pat_…">
      </label>
      <div class="actions"><button type="submit" class="primary" :disabled="busy || !input">{{ busy ? '正在连接…' : '连接' }}</button></div>
      <details>
        <summary>第一次用，怎么拿到令牌</summary>
        <ol class="plain-list">
          <li>打开 <a :href="tokenUrl" target="_blank" rel="noopener">GitHub 新建令牌</a>。</li>
          <li>Repository access 选「Only select repositories」，只勾 {{ syncRepo.split('/')[1] }}。</li>
          <li>确认 Permissions 里 Contents 是「Read and write」，点生成，把令牌粘贴到上面。</li>
        </ol>
        <p class="hint">令牌只保存在这台手机里，不会写进同步文件或备份。</p>
      </details>
    </form>
    <p v-if="error" class="notice error" role="alert">{{ error }}</p>
    <p v-if="message" class="hint" role="status">{{ message }}</p>
  </section>
</template>
