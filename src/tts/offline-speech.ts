// 离线日语朗读（piper-plus CSS10 日语模型）。合成在 Worker 中进行，播放用 Web Audio。
// 首次使用需下载引擎与模型，之后由 Service Worker 缓存，断网也能朗读。
import { ref } from 'vue'

export const offlineModelPath = 'tts/css10-ja/css10-ja-6lang-fp16.onnx'
// 引擎与模型原始约 120 MB，服务器压缩传输时约 60 MB。
export const offlineDownloadSize = '60～120 MB'
export const offlineState = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
export const offlineProgress = ref(0)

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
const clips = new Map<string, { samples: Float32Array; sampleRate: number }>()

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
  ready = request({ type: 'init', modelUrl }).then(() => { offlineState.value = 'ready' })
  ready.catch(() => {
    ready = undefined
    offlineState.value = 'error'
  })
  return ready
}

// 语速 1 倍对应模型推荐的自然语速（length_scale≈1.2）。
export function lengthScaleFor(rate: number) {
  const safe = Math.min(2, Math.max(0.3, rate || 1))
  return Math.round((1.2 / safe) * 100) / 100
}

async function synthesize(text: string, rate: number) {
  const key = lengthScaleFor(rate) + '\u0000' + text
  const cached = clips.get(key)
  if (cached) return cached
  await prepareOffline()
  const reply = await request({ type: 'speak', text, lengthScale: lengthScaleFor(rate) })
  if (reply.type !== 'audio') throw new Error('离线引擎没有返回音频')
  const clip = { samples: reply.samples, sampleRate: reply.sampleRate }
  clips.set(key, clip)
  if (clips.size > 30) clips.delete(clips.keys().next().value as string)
  return clip
}

let context: AudioContext | undefined
let source: AudioBufferSourceNode | undefined

// 必须在点击事件中同步调用：手机浏览器只允许用户操作时开启声音。
export function unlockAudio() {
  const Context = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Context) return
  context ??= new Context()
  if (context.state === 'suspended') void context.resume().catch(() => undefined)
}

export function stopOffline() {
  const current = source
  source = undefined
  if (current) {
    current.onended = null
    try { current.stop() } catch { /* 已经停止。 */ }
  }
}

// 合成并播放一遍。返回的 Promise 在播放结束时完成；onStart 在声音开始时调用。
export async function speakOffline(text: string, rate: number, onStart: () => void, isCurrent: () => boolean) {
  unlockAudio()
  const clip = await synthesize(text, rate)
  if (!isCurrent()) return
  if (!context) throw new Error('当前浏览器不支持 Web Audio')
  if (context.state === 'suspended') await context.resume()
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
