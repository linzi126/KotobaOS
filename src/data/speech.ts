// 日语朗读的语音选择。浏览器报告的语音差异很大：
// - 安卓 Chrome 可能把语言写成 ja_JP，或在首次加载时返回空列表；
// - 部分语音标为联网语音（localService 为 false）。
// 优先使用本机日语语音，其次联网日语语音；列表里没有日语语音时，
// 仍以 ja-JP 交给系统朗读，并如实提示可能不是日语发音。

export const SYSTEM_JAPANESE = ''

export const missingVoiceHelp = '浏览器语音列表里没有日语语音，已交给系统默认的日语朗读。若听到的不是日语，请安装日语语音包：'
  + '安卓：设置 → 文字转语音 → 首选引擎选“Google 语音服务” → 齿轮 → 安装语音数据 → 日语，下载后彻底关闭 Chrome 再打开。'
  + 'Windows：设置 → 时间和语言 → 语言和区域 → 添加“日本語”并勾选“文本到语音转换”。'
  + 'iPhone：设置 → 辅助功能 → 朗读内容 → 声音 → 日语。'

export const playbackFailedHelp = '日语朗读失败。请确认系统已安装日语语音包（安卓：设置 → 文字转语音 → Google 语音服务 → 安装语音数据 → 日语），然后彻底关闭浏览器再试。'

type VoiceInfo = Pick<SpeechSynthesisVoice, 'lang' | 'localService' | 'name' | 'voiceURI'>

export function isJapaneseLang(lang: string | undefined) {
  return /^ja(?:[-_]|$)/i.test((lang || '').trim())
}

export function japaneseVoices<T extends VoiceInfo>(voices: readonly T[]): T[] {
  return voices
    .filter(voice => isJapaneseLang(voice.lang))
    .sort((left, right) => Number(right.localService) - Number(left.localService))
}

export function voiceLabel(voice: VoiceInfo) {
  return voice.localService ? voice.name : voice.name + '（联网）'
}

export function utteranceLang(voice: VoiceInfo | undefined) {
  return voice ? voice.lang.trim().replace('_', '-') : 'ja-JP'
}
