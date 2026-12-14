// 统一的日语朗读：可选系统日语语音或内置离线引擎。
// 系统没有任何日语语音时默认使用离线引擎，不再把日语交给可能读成中文的系统默认引擎。
import { computed, onMounted, onScopeDispose, ref } from 'vue'
import { japaneseVoices, playbackFailedHelp, utteranceLang, voiceLabel } from './speech'
import { checkEngineCache, engineCached, offlineDiagnostics, offlineDownloadSize, offlineProgress, offlineState, prepareOffline, speakOffline, stopOffline, unlockAudio } from '../tts/offline-speech'

export const OFFLINE_VOICE = 'offline'
export const SYSTEM_DEFAULT_VOICE = 'system'
const choiceKey = 'kotoba-voice-choice'

export function defaultVoiceChoice(stored: string | null, available: readonly string[]) {
  if (stored === OFFLINE_VOICE || stored === SYSTEM_DEFAULT_VOICE) return stored
  if (stored && available.includes(stored)) return stored
  return available[0] ?? OFFLINE_VOICE
}

function readChoice() {
  try { return localStorage.getItem(choiceKey) } catch { return null }
}

export type PlayHandlers = { onStart: () => void; onEnd: () => void; onError: (message: string) => void }

export function useJapanesePlayer() {
  const synthesis = typeof window.speechSynthesis !== 'undefined' ? window.speechSynthesis : undefined
  const voices = ref<SpeechSynthesisVoice[]>([])
  const choice = ref(OFFLINE_VOICE)
  let explicit = false
  let generation = 0

  const options = computed(() => [
    ...voices.value.map(voice => ({ value: voice.voiceURI, label: voiceLabel(voice) })),
    { value: OFFLINE_VOICE, label: '内置离线日语引擎' },
    { value: SYSTEM_DEFAULT_VOICE, label: '系统默认（可能不是日语）' },
  ])
  const offlineStatus = computed(() => {
    if (choice.value !== OFFLINE_VOICE) return ''
    if (offlineState.value === 'loading') {
      if (engineCached()) return '正在从本机加载离线日语引擎（不耗流量）…'
      const percent = Math.round(offlineProgress.value * 100)
      return '正在下载离线日语引擎…' + (percent > 0 ? percent + '%' : '') + '仅首次需要约 ' + offlineDownloadSize + '，可能需要几分钟，请保持页面打开；之后从本机读取，不再耗流量。'
    }
    if (offlineState.value === 'error') return '离线日语引擎加载失败，请联网后重试。'
    return ''
  })

  const usesOffline = computed(() => choice.value === OFFLINE_VOICE)
  const choiceWarning = computed(() => choice.value === SYSTEM_DEFAULT_VOICE && !voices.value.length
    ? '手机没有日语语音，“系统默认”可能读成中文或没有声音。建议改选“内置离线日语引擎”。' : '')

  function loadVoices() {
    voices.value = synthesis ? japaneseVoices(synthesis.getVoices()) : []
    const stored = explicit ? choice.value : readChoice()
    choice.value = defaultVoiceChoice(stored, voices.value.map(voice => voice.voiceURI))
  }

  function choose(value: string) {
    explicit = true
    choice.value = value
    try { localStorage.setItem(choiceKey, value) } catch { /* 仅本次生效。 */ }
    if (value === OFFLINE_VOICE) void prepareOffline().catch(() => undefined)
  }

  function cancel() {
    generation++
    stopOffline()
    synthesis?.cancel()
  }

  // 播放一遍 text。调用方负责循环与计数。
  function playOnce(text: string, rate: number, handlers: PlayHandlers) {
    const id = ++generation
    const isCurrent = () => id === generation
    if (choice.value === OFFLINE_VOICE) {
      unlockAudio()
      // 离线引擎固定用正常语速。
      speakOffline(text, 1, () => { if (isCurrent()) handlers.onStart() }, isCurrent)
        .then(() => { if (isCurrent()) handlers.onEnd() })
        .catch(() => {
          if (!isCurrent()) return
          const reason = offlineDiagnostics.value.error
          handlers.onError('离线日语引擎无法播放' + (reason ? '（' + reason + '）' : '') + '。请打开下方“语音诊断”点“测试离线发音”，把结果截图反馈。')
        })
      return
    }
    if (!synthesis || typeof SpeechSynthesisUtterance === 'undefined') {
      handlers.onError('当前浏览器不支持系统语音，请改用“内置离线日语引擎”。')
      return
    }
    const voice = voices.value.find(entry => entry.voiceURI === choice.value)
    try {
      synthesis.cancel()
      const utterance = new SpeechSynthesisUtterance(text)
      if (voice) utterance.voice = voice
      utterance.lang = utteranceLang(voice)
      utterance.rate = rate
      utterance.onstart = () => { if (isCurrent()) handlers.onStart() }
      utterance.onend = () => { if (isCurrent()) handlers.onEnd() }
      utterance.onerror = () => { if (isCurrent()) handlers.onError(playbackFailedHelp) }
      synthesis.speak(utterance)
    } catch { handlers.onError(playbackFailedHelp) }
  }

  onMounted(() => {
    loadVoices()
    // 引擎已缓存时提前从本机加载（不耗流量），点播放更快出声；未缓存时等用户点播放再下载。
    void checkEngineCache().then(() => {
      if (choice.value === OFFLINE_VOICE && engineCached()) void prepareOffline().catch(() => undefined)
    })
    synthesis?.addEventListener('voiceschanged', loadVoices)
  })
  onScopeDispose(() => {
    cancel()
    synthesis?.removeEventListener('voiceschanged', loadVoices)
  })

  return { voices, choice, options, offlineStatus, choiceWarning, usesOffline, choose, playOnce, cancel, loadVoices }
}
