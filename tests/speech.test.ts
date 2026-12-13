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
    expect(lengthScaleFor(1)).toBe(1.2)
    expect(lengthScaleFor(1.5)).toBe(0.8)
    expect(lengthScaleFor(0.5)).toBe(2.4)
    expect(lengthScaleFor(0)).toBe(1.2)
    expect(lengthScaleFor(100)).toBe(0.6)
  })
})
