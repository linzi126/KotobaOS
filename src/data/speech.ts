// 日语朗读：优先使用设备自带的日语语音（安卓上通常就是 Google 语音引擎），
// 没有日语语音时改用 Google 在线朗读。朗读只会在用户点击播放时发送当前这段日语。
export type SpeechMode = 'auto' | 'system' | 'google' | 'off'
export type Engine = 'system' | 'google'

export function isJapaneseVoice(voice: Pick<SpeechSynthesisVoice, 'lang'>) {
  return /^ja([-_]|$)/iu.test(voice.lang)
}

export function pickJapaneseVoice(voices: SpeechSynthesisVoice[]) {
  const japanese = voices.filter(isJapaneseVoice)
  return japanese.find(voice => voice.localService) ?? japanese[0]
}

export type SpeechLanguage = 'ja' | 'zh'
export function pickChineseVoice(voices: SpeechSynthesisVoice[]) {
  // 粤语不算；优先普通话，再优先本机语音。
  const chinese = voices.filter(voice => /^(?:zh|cmn)([-_]|$)/iu.test(voice.lang) && !/hk|yue/iu.test(voice.lang))
  const mainland = chinese.filter(voice => /cn|hans/iu.test(voice.lang))
  const list = mainland.length ? mainland : chinese
  return list.find(voice => voice.localService) ?? list[0]
}

export function googleTtsUrl(text: string, language: SpeechLanguage = 'ja') {
  return 'https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=' + (language === 'zh' ? 'zh-CN' : 'ja') + '&q=' + encodeURIComponent(text)
}

/** Google 在线朗读单次最多约 200 字，按句读切分。 */
export function splitForTts(text: string, max = 180) {
  const pieces = text.trim().split(/(?<=[。！？!?、，\n])/u).map(piece => piece.trim()).filter(Boolean)
  const chunks: string[] = []
  for (const piece of pieces) {
    for (let start = 0; start < piece.length; start += max) {
      const part = piece.slice(start, start + max)
      const last = chunks.at(-1)
      if (last !== undefined && last.length + part.length <= max) chunks[chunks.length - 1] = last + part
      else chunks.push(part)
    }
  }
  return chunks
}

function voices(): Promise<SpeechSynthesisVoice[]> {
  if (!('speechSynthesis' in window)) return Promise.resolve([])
  const list = speechSynthesis.getVoices()
  if (list.length) return Promise.resolve(list)
  return new Promise(resolve => {
    const done = () => resolve(speechSynthesis.getVoices())
    speechSynthesis.addEventListener('voiceschanged', done, { once: true })
    setTimeout(done, 1200)
  })
}

export async function systemVoice() {
  return pickJapaneseVoice(await voices())
}

// 只用一个播放器：苹果手机只允许点过的播放器继续播，连续朗读时换新的会被拦下。
let player: HTMLAudioElement | undefined
let settle: (() => void) | undefined
let generation = 0

export function stopSpeaking() {
  generation++
  player?.pause()
  settle?.()
  settle = undefined
  if ('speechSynthesis' in window) speechSynthesis.cancel()
}

/** 现在这一次朗读的编号；按钮消失时用来确认还是不是自己放的。 */
export const speechRun = () => generation

function speakSystem(text: string, voice: SpeechSynthesisVoice, rate: number) {
  return new Promise<void>((resolve, reject) => {
    const utterance = new SpeechSynthesisUtterance(text)
    try { utterance.voice = voice } catch { /* 个别浏览器不接受该对象时仍按语言选择语音 */ }
    utterance.lang = voice.lang.replace('_', '-')
    utterance.rate = rate
    utterance.onend = () => resolve()
    utterance.onerror = event => event.error === 'interrupted' || event.error === 'canceled' ? resolve() : reject(new Error('系统语音播放失败（' + event.error + '）。'))
    speechSynthesis.speak(utterance)
  })
}

async function speakGoogle(text: string, rate: number, language: SpeechLanguage) {
  const run = generation
  for (const chunk of splitForTts(text)) {
    if (run !== generation) return
    const audio = player ??= new Audio()
    await new Promise<void>((resolve, reject) => {
      settle = resolve
      audio.onended = () => resolve()
      audio.onerror = () => reject(new Error(navigator.onLine === false ? '当前离线，Google 在线朗读不可用。' : 'Google 在线朗读加载失败，请检查网络。'))
      audio.src = googleTtsUrl(chunk, language)
      audio.playbackRate = rate
      audio.play().catch((error: unknown) => {
        // 停止或换下一个时的中断不算失败；加载失败由 onerror 说明。
        if (run !== generation) resolve()
        else if (error instanceof DOMException && error.name === 'NotAllowedError') reject(new Error('浏览器阻止了播放，请再点一次播放。'))
        else setTimeout(() => reject(new Error('Google 在线朗读加载失败，请检查网络。')), 300)
      })
    })
  }
}

/** 朗读日语（或中文）。返回实际使用的引擎；两种方式都不可用时抛出说明原因的错误。 */
export async function speak(text: string, mode: SpeechMode, rate = 0.9, language: SpeechLanguage = 'ja'): Promise<Engine> {
  if (!text.trim()) throw new Error('没有可朗读的内容。')
  if (mode === 'off') throw new Error('朗读已在设置中关闭。')
  stopSpeaking()
  const run = generation
  if (mode !== 'google') {
    const voice = language === 'zh' ? pickChineseVoice(await voices()) : await systemVoice()
    if (run !== generation) return 'system'
    if (voice) {
      await speakSystem(text, voice, rate)
      return 'system'
    }
    if (mode === 'system' && language === 'zh') throw new Error('这台设备没有中文语音。')
    if (mode === 'system') throw new Error('这台设备没有日语语音。安卓：设置 → 文字转语音 → 安装 Google 语音引擎的日语数据；iPhone：设置 → 辅助功能 → 朗读内容 → 声音 → 日语。')
  }
  await speakGoogle(text, rate, language)
  return 'google'
}
