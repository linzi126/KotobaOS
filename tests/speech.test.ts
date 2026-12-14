import { describe, expect, it } from 'vitest'
import { toHiragana } from '../src/data/reading'
import { googleTtsUrl, pickJapaneseVoice, splitForTts } from '../src/data/speech'

describe('朗读', () => {
  it('识别 ja-JP 和安卓的 ja_JP 语音，优先本机语音', () => {
    const voices = [
      { name: 'Chinese', lang: 'zh-CN', localService: true },
      { name: 'Online JA', lang: 'ja-JP', localService: false },
      { name: 'Android JA', lang: 'ja_JP', localService: true },
    ] as SpeechSynthesisVoice[]
    expect(pickJapaneseVoice(voices)?.name).toBe('Android JA')
    expect(pickJapaneseVoice(voices.slice(0, 2))?.name).toBe('Online JA')
    expect(pickJapaneseVoice(voices.slice(0, 1))).toBeUndefined()
  })

  it('Google 在线朗读的地址与长文本切分', () => {
    expect(googleTtsUrl('お会計')).toBe('https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=ja&q=%E3%81%8A%E4%BC%9A%E8%A8%88')
    const long = 'あ'.repeat(150) + '。' + 'い'.repeat(150) + '。'
    const chunks = splitForTts(long)
    expect(chunks.every(chunk => chunk.length <= 180)).toBe(true)
    expect(chunks.join('')).toBe(long)
    expect(splitForTts('短い。文です。')).toEqual(['短い。文です。'])
  })
})

describe('读音', () => {
  it('片假名转平假名', () => {
    expect(toHiragana('カイケイ')).toBe('かいけい')
  })
})
