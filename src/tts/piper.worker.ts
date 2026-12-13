// 离线日语朗读：在 Worker 中运行 piper-plus（VITS）+ onnxruntime-web，不依赖系统语音。
import * as ort from 'onnxruntime-web/wasm'
import ortWasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import { PiperPlus } from 'piper-plus'

type Request =
  | { id: number; type: 'init'; modelUrl: string }
  | { id: number; type: 'speak'; text: string; lengthScale: number }

ort.env.wasm.wasmPaths = { wasm: new URL(ortWasm, self.location.href).href }
ort.env.wasm.numThreads = 1
ort.env.wasm.proxy = false

let engine: Promise<PiperPlus> | undefined

function init(modelUrl: string, id: number) {
  engine ??= PiperPlus.initialize({
    model: modelUrl,
    ort,
    showModelNotice: false,
    wasmLoader: async () => {
      const module = await import('piper-plus/wasm/multilingual')
      await module.default()
      return module
    },
    onProgress: ({ stage, progress }: { stage: string; progress: number }) =>
      self.postMessage({ id, type: 'progress', stage, progress }),
  })
  engine.catch(() => { engine = undefined })
  return engine
}

self.onmessage = async (event: MessageEvent<Request>) => {
  const request = event.data
  try {
    if (request.type === 'init') {
      await init(request.modelUrl, request.id)
      self.postMessage({ id: request.id, type: 'ready' })
      return
    }
    if (!engine) throw new Error('engine not initialized')
    const tts = await engine
    const result = await tts.synthesize(request.text, { language: 'ja', lengthScale: request.lengthScale })
    const samples = Float32Array.from(result.samples)
    self.postMessage({ id: request.id, type: 'audio', samples, sampleRate: result.sampleRate }, { transfer: [samples.buffer] })
  } catch (error) {
    self.postMessage({ id: request.id, type: 'error', message: error instanceof Error ? error.message : String(error) })
  }
}
