import { describe, expect, it } from 'vitest'
import { isJapaneseLang, japaneseVoices, utteranceLang, voiceLabel } from '../src/data/speech'

const voice = (name: string, lang: string, localService: boolean) => ({ name, lang, localService, voiceURI: name })

describe('日语语音选择', () => {
  it('识别连字符、下划线和裸语言代码', () => {
    expect(['ja-JP', 'ja_JP', 'JA', ' ja-jp ']).toSatisfy((langs: string[]) => langs.every(isJapaneseLang))
    expect(['jav', 'zh-CN', 'en-US', '']).toSatisfy((langs: string[]) => !langs.some(isJapaneseLang))
  })

  it('保留联网日语语音，本机语音排在前面', () => {
    const list = [voice('online', 'ja-JP', false), voice('chinese', 'zh_CN', true), voice('android', 'ja_JP', true)]
    expect(japaneseVoices(list).map(entry => entry.name)).toEqual(['android', 'online'])
    expect(voiceLabel(list[0])).toBe('online（联网）')
  })

  it('朗读语言统一为 BCP 47，没有语音时交给系统 ja-JP', () => {
    expect(utteranceLang(voice('android', 'ja_JP', true))).toBe('ja-JP')
    expect(utteranceLang(undefined)).toBe('ja-JP')
  })
})

describe('日语朗读选择', () => {
  it('没有日语语音时默认用离线引擎，有则用第一个系统语音，保留有效的已存选择', async () => {
    const { defaultVoiceChoice, OFFLINE_VOICE, SYSTEM_DEFAULT_VOICE } = await import('../src/data/japanese-player')
    expect(defaultVoiceChoice(null, [])).toBe(OFFLINE_VOICE)
    expect(defaultVoiceChoice(null, ['a', 'b'])).toBe('a')
    expect(defaultVoiceChoice('b', ['a', 'b'])).toBe('b')
    expect(defaultVoiceChoice('gone', [])).toBe(OFFLINE_VOICE)
    expect(defaultVoiceChoice(SYSTEM_DEFAULT_VOICE, ['a'])).toBe(SYSTEM_DEFAULT_VOICE)
    expect(defaultVoiceChoice(OFFLINE_VOICE, ['a'])).toBe(OFFLINE_VOICE)
  })

  it('语速换算为模型的 length_scale，并限制在安全范围', async () => {
    const { lengthScaleFor } = await import('../src/tts/offline-speech')
    expect(lengthScaleFor(1)).toBe(1.4)
    expect(lengthScaleFor(0)).toBe(1.4)
    expect(lengthScaleFor(0.5)).toBe(2.8)
    expect(lengthScaleFor(100)).toBe(0.7)
  })
})

describe('离线引擎音频', () => {
  it('生成 16 位单声道 WAV，并计算音量峰值', async () => {
    const { encodeWav, peakOf } = await import('../src/tts/offline-speech')
    const samples = new Float32Array([0, 0.5, -1, 2])
    const view = new DataView(await encodeWav(samples, 22050).arrayBuffer())
    const ascii = (offset: number) => String.fromCharCode(...new Uint8Array(view.buffer, offset, 4))
    expect([ascii(0), ascii(8), ascii(12), ascii(36)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data'])
    expect(view.getUint32(24, true)).toBe(22050)
    expect(view.getUint16(22, true)).toBe(1)
    expect(view.getUint32(40, true)).toBe(8)
    expect([0, 1, 2, 3].map(i => view.getInt16(44 + i * 2, true))).toEqual([0, 16383, -32768, 32767])
    expect(peakOf(samples)).toBe(2)
    expect(peakOf(new Float32Array(10))).toBe(0)
  })

  it('前后补静音，内容原样保留在中间', async () => {
    const { padSilence } = await import('../src/tts/offline-speech')
    const padded = padSilence(new Float32Array([0.5, -0.5]), 100)
    expect(padded.length).toBe(50 + 2 + 25)
    expect(padded[49]).toBe(0)
    expect([padded[50], padded[51]]).toEqual([0.5, -0.5])
    expect(padded[52]).toBe(0)
  })

  it('偏轻的合成音频放大到峰值约 0.9，最多 8 倍，静音和已够响的不变', async () => {
    const { normalize, peakOf } = await import('../src/tts/offline-speech')
    expect(peakOf(normalize(new Float32Array([0.2, -0.1])))).toBeCloseTo(0.9, 3)
    expect(peakOf(normalize(new Float32Array([0.05])))).toBeCloseTo(0.4, 3)
    expect(peakOf(normalize(new Float32Array([0.5, -0.3])))).toBeCloseTo(0.9, 3)
    expect(peakOf(normalize(new Float32Array([0.95])))).toBeCloseTo(0.95, 3)
    expect(peakOf(normalize(new Float32Array([0.001])))).toBeCloseTo(0.001, 3)
  })
})
