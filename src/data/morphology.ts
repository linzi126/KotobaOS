import type { IpadicFeatures } from 'kuromoji'
import { normalized } from './search-keys'

type Token = Pick<IpadicFeatures, 'surface_form' | 'basic_form' | 'reading' | 'pos' | 'pos_detail_1' | 'word_type'>
type Analysis = { surface: string; lemma: string; kana: string }
type WorkerReply = { id: number; tokens?: Token[]; error?: string }
let worker: Worker | undefined
let requestId = 0
let queue: Promise<unknown> = Promise.resolve()

export function morphologyCandidates(tokens: Token[]) {
  const candidates = new Map<string, Analysis>()
  for (const token of tokens) {
    const { surface_form: surface, basic_form: basic, reading, pos, pos_detail_1: detail } = token
    if (!['名詞', '動詞', '形容詞', '副詞', '連体詞', '感動詞'].includes(pos)
      || ['非自立', '接尾', '数'].includes(detail) || !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(surface)) continue
    const lemma = token.word_type === 'KNOWN' && basic && basic !== '*' ? basic : surface
    // The tokenizer supplies the surface reading. A changed lemma needs a dictionary match or manual reading.
    const kana = lemma === surface && reading && reading !== '*' ? normalized(reading) : ''
    const key = normalized(lemma)
    if (!candidates.has(key)) candidates.set(key, { surface, lemma, kana })
  }
  return [...candidates.values()]
}

async function tokenize(text: string) {
  const id = ++requestId
  const base = new URL(import.meta.env.BASE_URL + 'morphology/0.1.2/', document.baseURI).href
  const active = worker ??= new Worker(new URL('../workers/morphology.ts', import.meta.url))
  return new Promise<Token[]>((resolve, reject) => {
    function cleanup() {
      clearTimeout(timer)
      active.removeEventListener('message', message)
      active.removeEventListener('error', crashed)
    }
    function failed(error: Error) {
      cleanup()
      active.terminate()
      worker = undefined
      reject(error)
    }
    function crashed() { failed(new Error('形态分析组件无法启动。')) }
    function message(event: MessageEvent<WorkerReply>) {
      if (event.data.id !== id) return
      if (!event.data.tokens) {
        failed(new Error(event.data.error || '形态分析失败。'))
        return
      }
      cleanup()
      resolve(event.data.tokens)
    }
    const timer = setTimeout(() => failed(new Error('形态分析超时，请检查连接后重试。')), 60_000)
    active.addEventListener('message', message)
    active.addEventListener('error', crashed, { once: true })
    active.postMessage({ id, text, base })
  })
}

function tokenizeInOrder(text: string) {
  const next = queue.then(() => tokenize(text))
  queue = next.catch(() => undefined)
  return next
}

export function analyzeJapanese(text: string) {
  return tokenizeInOrder(text).then(morphologyCandidates)
}

export async function suggestRuby(text: string) {
  const parts: { text: string; reading: string }[] = []
  let offset = 0
  for (const token of await tokenizeInOrder(text)) {
    const surface = token.surface_form
    if (!surface) continue
    const start = text.indexOf(surface, offset)
    if (start < 0) return [{ text, reading: '' }]
    if (start > offset) parts.push({ text: text.slice(offset, start), reading: '' })
    const reading = /\p{Script=Han}/u.test(surface) && token.reading && token.reading !== '*'
      ? normalized(token.reading)
      : ''
    parts.push({ text: surface, reading })
    offset = start + surface.length
  }
  if (offset < text.length) parts.push({ text: text.slice(offset), reading: '' })
  return parts
}
