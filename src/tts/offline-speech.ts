// 离线日语朗读（piper-plus CSS10 日语模型）。合成在 Worker 中进行，播放用 Web Audio。
// 首次使用需下载引擎与模型，之后由 Service Worker 缓存，断网也能朗读。
import { ref } from 'vue'

export const offlineModelPath = 'tts/css10-ja/css10-ja-6lang-fp16.onnx'
// 引擎与模型原始约 120 MB，服务器压缩传输时约 60 MB。
export const offlineDownloadSize = '60～120 MB'
export const offlineState = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
export const offlineProgress = ref(0)
// 引擎文件（Worker、两个 WASM、模型及其配置）在 kotoba-tts-engine 缓存中的数量。
export const engineCacheName = 'kotoba-tts-engine'
export const engineFileCount = 5
export const cachedEngineFiles = ref<number | undefined>()

export async function checkEngineCache() {
  try {
    if (typeof caches === 'undefined') return (cachedEngineFiles.value = 0)
    if (!(await caches.has(engineCacheName))) return (cachedEngineFiles.value = 0)
    const keys = await (await caches.open(engineCacheName)).keys()
    const wanted = /\/(?:assets\/(?:piper\.worker-[^/]+\.js|ort-wasm[^/]*\.wasm|piper_plus_wasm[^/]*\.wasm)|tts\/[^/]+\/[^/]+\.onnx(?:\.json)?)$/
    return (cachedEngineFiles.value = Math.min(engineFileCount, keys.filter(request => wanted.test(new URL(request.url).pathname)).length))
  } catch { return (cachedEngineFiles.value = 0) }
}

export function engineCached() {
  return (cachedEngineFiles.value ?? 0) >= engineFileCount
}

type Reply =
  | { id: number; type: 'progress'; progress: number }
  | { id: number; type: 'ready' }
  | { id: number; type: 'audio'; samples: Float32Array; sampleRate: number }
  | { id: number; type: 'error'; message: string }

type Pending = { resolve: (reply: Reply) => void; reject: (error: Error) => void }

let worker: Worker | undefined
let ready: Promise<void> | undefined
let nextId = 1
const pending = new Map<number, Pending>()
const clips = new Map<string, { samples: Float32Array; sampleRate: number; rawPeak: number }>()

function connect() {
  if (worker) return worker
  worker = new Worker(new URL('./piper.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (event: MessageEvent<Reply>) => {
    const reply = event.data
    if (reply.type === 'progress') {
      offlineProgress.value = Math.max(offlineProgress.value, Math.min(1, reply.progress || 0))
      return
    }
    const waiting = pending.get(reply.id)
    if (!waiting) return
    pending.delete(reply.id)
    if (reply.type === 'error') waiting.reject(new Error(reply.message))
    else waiting.resolve(reply)
  }
  worker.onerror = () => {
    for (const waiting of pending.values()) waiting.reject(new Error('离线引擎加载失败'))
    pending.clear()
    worker?.terminate()
    worker = undefined
    ready = undefined
    offlineState.value = 'error'
  }
  return worker
}

function request(message: Record<string, unknown>) {
  const id = nextId++
  const target = connect()
  return new Promise<Reply>((resolve, reject) => {
    pending.set(id, { resolve, reject })
    target.postMessage({ ...message, id })
  })
}

// 准备离线引擎：首次下载约 60～120 MB，之后从本机缓存读取。
export function prepareOffline() {
  if (ready) return ready
  offlineState.value = 'loading'
  offlineProgress.value = 0
  const modelUrl = new URL(offlineModelPath, document.baseURI).href
  ready = request({ type: 'init', modelUrl }).then(() => {
    offlineState.value = 'ready'
    void checkEngineCache()
  })
  ready.catch(() => {
    ready = undefined
    offlineState.value = 'error'
  })
  return ready
}

// 语速 1 倍对应正常语速。模型 length_scale 为 1 时偏快，用户反馈 1.2 仍偏快，取 1.4。
export const naturalLengthScale = 1.4
export function lengthScaleFor(rate: number) {
  const safe = Math.min(2, Math.max(0.3, rate || 1))
  return Math.round((naturalLengthScale / safe) * 100) / 100
}

async function synthesize(text: string, rate: number) {
  const key = lengthScaleFor(rate) + '\u0000' + text
  const cached = clips.get(key)
  if (cached) return cached
  await prepareOffline()
  const reply = await request({ type: 'speak', text, lengthScale: lengthScaleFor(rate) })
  if (reply.type !== 'audio') throw new Error('离线引擎没有返回音频')
  const rawPeak = peakOf(reply.samples)
  const clip = { samples: padSilence(normalize(reply.samples, rawPeak), reply.sampleRate), sampleRate: reply.sampleRate, rawPeak }
  clips.set(key, clip)
  if (clips.size > 30) clips.delete(clips.keys().next().value as string)
  return clip
}

// —— 播放 ——
// 安卓浏览器对“异步合成后再用 Web Audio 播放”限制较多，可能无声且不报错。
// 因此优先用 <audio> 播放 WAV（在点击时先用静音片段解锁），失败时再退回 Web Audio。
export type OfflineDiagnostics = {
  step: string; error: string; method: '' | 'audio' | 'webaudio'
  seconds: number; peak: number; playPeak: number; synthMs: number; contextState: string
}
export const offlineDiagnostics = ref<OfflineDiagnostics>({ step: '', error: '', method: '', seconds: 0, peak: 0, playPeak: 0, synthMs: 0, contextState: '' })
function note(patch: Partial<OfflineDiagnostics>) {
  offlineDiagnostics.value = { ...offlineDiagnostics.value, ...patch }
}

// 16 位单声道 PCM WAV。
export function encodeWav(samples: Float32Array, sampleRate: number) {
  const buffer = new ArrayBuffer(44 + samples.length * 2)
  const view = new DataView(buffer)
  const ascii = (offset: number, value: string) => { for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i)) }
  ascii(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); ascii(8, 'WAVE')
  ascii(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true)
  ascii(36, 'data'); view.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i++) {
    const value = Math.max(-1, Math.min(1, samples[i]))
    view.setInt16(44 + i * 2, value < 0 ? value * 0x8000 : value * 0x7fff, true)
  }
  return new Blob([buffer], { type: 'audio/wav' })
}

// 模型输出偏轻（峰值约 0.2），手机外放几乎听不到：放大到峰值约 0.9，最多放大 8 倍。
export function normalize(samples: Float32Array, peak = peakOf(samples)) {
  if (peak < 0.01) return samples
  const gain = Math.min(8, 0.9 / peak)
  if (gain <= 1) return samples
  return samples.map(value => value * gain)
}

// 安卓的音频输出空闲时会休眠，开始播放的前零点几秒常被吞掉，单词（约 0.7 秒）几乎听不到。
// 前面加 0.5 秒、后面加 0.25 秒静音，先唤醒输出再读内容。
export const leadSeconds = 0.5
export const tailSeconds = 0.25
export function padSilence(samples: Float32Array, sampleRate: number) {
  const lead = Math.round(sampleRate * leadSeconds)
  const padded = new Float32Array(lead + samples.length + Math.round(sampleRate * tailSeconds))
  padded.set(samples, lead)
  return padded
}

export function peakOf(samples: Float32Array) {
  let peak = 0
  for (const value of samples) peak = Math.max(peak, Math.abs(value))
  return Math.round(peak * 1000) / 1000
}

let silentWav = ''
let element: HTMLAudioElement | undefined
let context: AudioContext | undefined
let source: AudioBufferSourceNode | undefined
let objectUrl = ''

function audioElement() {
  element ??= new Audio()
  element.preload = 'auto'
  return element
}

// 必须在点击事件中同步调用：手机浏览器只允许用户操作时开启声音。
export function unlockAudio() {
  const audio = audioElement()
  if (!objectUrl && audio.paused) {
    silentWav ||= URL.createObjectURL(encodeWav(new Float32Array(2205), 22050))
    audio.src = silentWav
    void audio.play().catch(() => undefined)
  }
  const Context = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (Context) {
    context ??= new Context()
    if (context.state === 'suspended') void context.resume().catch(() => undefined)
    note({ contextState: context.state })
  }
}

export function stopOffline() {
  if (element && !element.paused) element.pause()
  if (element) { element.onended = null; element.onerror = null; element.onplaying = null }
  const current = source
  source = undefined
  if (current) {
    current.onended = null
    try { current.stop() } catch { /* 已经停止。 */ }
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string) {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms)
    promise.then(value => { clearTimeout(timer); resolve(value) }, error => { clearTimeout(timer); reject(error) })
  })
}

function playWithElement(clip: { samples: Float32Array; sampleRate: number }, onStart: () => void) {
  const audio = audioElement()
  stopOffline()
  if (objectUrl) URL.revokeObjectURL(objectUrl)
  objectUrl = URL.createObjectURL(encodeWav(clip.samples, clip.sampleRate))
  audio.src = objectUrl
  audio.currentTime = 0
  return new Promise<void>((resolve, reject) => {
    let started = false
    const fail = (message: string) => { clearTimeout(startTimer); reject(new Error(message)) }
    const startTimer = setTimeout(() => { if (!started) { audio.pause(); fail('音频播放器 4 秒内没有开始播放') } }, 4000)
    audio.onplaying = () => { if (started) return; started = true; clearTimeout(startTimer); onStart() }
    audio.onended = () => { clearTimeout(startTimer); if (started) resolve(); else fail('音频播放器没有播放就结束了') }
    audio.onerror = () => fail('音频播放器无法解码 WAV')
    audio.play().catch((error: unknown) => fail('音频播放器被浏览器阻止：' + (error instanceof Error ? error.name : String(error))))
  })
}

async function playWithContext(clip: { samples: Float32Array; sampleRate: number }, onStart: () => void) {
  if (!context) throw new Error('当前浏览器不支持 Web Audio')
  if (context.state === 'suspended') await withTimeout(context.resume(), 2000, 'Web Audio 无法开启（' + context.state + '）')
  note({ contextState: context.state })
  const buffer = context.createBuffer(1, clip.samples.length, clip.sampleRate)
  buffer.copyToChannel(clip.samples as Float32Array<ArrayBuffer>, 0)
  stopOffline()
  const node = context.createBufferSource()
  node.buffer = buffer
  node.connect(context.destination)
  source = node
  await new Promise<void>(resolve => {
    node.onended = () => {
      if (source === node) source = undefined
      resolve()
    }
    node.start()
    onStart()
  })
}

// 合成并播放一遍。返回的 Promise 在播放结束时完成；onStart 在声音开始时调用。
export async function speakOffline(text: string, rate: number, onStart: () => void, isCurrent: () => boolean) {
  unlockAudio()
  note({ step: '合成中', error: '', method: '' })
  const began = performance.now()
  let clip: { samples: Float32Array; sampleRate: number; rawPeak: number }
  try {
    clip = await synthesize(text, rate)
  } catch (error) {
    note({ step: '合成失败', error: error instanceof Error ? error.message : String(error) })
    throw error
  }
  const seconds = Math.round((clip.samples.length / clip.sampleRate - leadSeconds - tailSeconds) * 100) / 100
  const peak = clip.rawPeak
  note({ step: '播放中', seconds, peak, playPeak: peakOf(clip.samples), synthMs: Math.round(performance.now() - began) })
  if (!isCurrent()) return
  if (peak < 0.01) {
    note({ step: '合成结果为静音', error: '模型输出音量为 ' + peak })
    throw new Error('合成结果为静音')
  }
  try {
    note({ method: 'audio' })
    await playWithElement(clip, onStart)
    note({ step: '播放完成' })
    return
  } catch (error) {
    note({ error: error instanceof Error ? error.message : String(error) })
    if (!isCurrent()) return
  }
  try {
    note({ method: 'webaudio', step: '改用 Web Audio 播放' })
    await playWithContext(clip, onStart)
    note({ step: '播放完成' })
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    note({ step: '播放失败', error: offlineDiagnostics.value.error + '；' + reason })
    throw error
  }
}
