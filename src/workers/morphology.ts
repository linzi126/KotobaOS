import type { IpadicFeatures, Tokenizer, builder as tokenizerBuilder } from 'kuromoji'

type Kuromoji = { builder: typeof tokenizerBuilder }
type AnalysisToken = Pick<IpadicFeatures, 'surface_form' | 'basic_form' | 'reading' | 'pos' | 'pos_detail_1' | 'word_type'>
type Request = { id: number; text: string; base: string }
type Scope = {
  kuromoji?: Kuromoji
  importScripts(...urls: string[]): void
  onmessage: ((event: MessageEvent<Request>) => void) | null
  postMessage(value: unknown): void
}
const scope = self as unknown as Scope
let tokenizer: Promise<Tokenizer<IpadicFeatures>> | undefined

function load(base: string) {
  if (!tokenizer) {
    tokenizer = new Promise((resolve, reject) => {
      scope.importScripts(new URL('kuromoji.js', base).href)
      if (!scope.kuromoji) throw new Error('Missing Kuromoji loader')
      scope.kuromoji.builder({ dicPath: new URL('dict/', base).pathname }).build((error, value) => {
        if (error) reject(error)
        else if (value) resolve(value)
        else reject(new Error('Missing tokenizer'))
      })
    })
  }
  return tokenizer
}

scope.onmessage = async ({ data }) => {
  try {
    const engine = await load(data.base)
    const tokens: AnalysisToken[] = engine.tokenize(data.text).map(token => ({
      surface_form: token.surface_form, basic_form: token.basic_form, reading: token.reading,
      pos: token.pos, pos_detail_1: token.pos_detail_1, word_type: token.word_type,
    }))
    scope.postMessage({ id: data.id, tokens })
  } catch {
    scope.postMessage({ id: data.id, error: '形态分析词典加载失败，请联网重试。' })
  }
}
