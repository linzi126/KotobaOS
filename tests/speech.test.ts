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
