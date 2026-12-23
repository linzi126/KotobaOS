import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

function memory(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value) } }
}
beforeEach(() => { vi.resetModules(); vi.stubGlobal('localStorage', memory()); vi.stubGlobal('sessionStorage', memory()) })
afterEach(() => { vi.unstubAllGlobals() })
const load = () => import('../src/data/listen')

describe('连续朗读', () => {
  it('选项：坏数据和不支持的停顿时间用默认值', async () => {
    const { parseListenOptions } = await load()
    const defaults = { hideMeaning: false, recall: true, gap: 3, readMeaning: false, shuffle: false }
    expect(parseListenOptions({})).toEqual(defaults)
    expect(parseListenOptions({ gap: 999, recall: 'x' as unknown as boolean })).toEqual(defaults)
    expect(parseListenOptions({ gap: 5, recall: false, hideMeaning: true })).toEqual({ ...defaults, gap: 5, recall: false, hideMeaning: true })
    vi.resetModules()
    vi.stubGlobal('localStorage', memory({ 'kotoba-listen-options': '{坏的', 'kotoba-listen-place': 'null' }))
    const again = await load()
    expect({ ...again.listenOptions }).toEqual(defaults)
    expect(again.findPlace('a', ['1', '2'])).toBe(0)
  })

  it('刷新后还是同一个列表；同一种筛选才接着上次的地方', async () => {
    const first = await load()
    expect(first.getListenList()).toEqual({ ids: [], key: '' })
    first.setListenList(['1', '2', '3'], 'a')
    first.savePlace('a', '3')
    vi.resetModules()
    const second = await load()
    expect(second.getListenList()).toEqual({ ids: ['1', '2', '3'], key: 'a' })
    expect(second.findPlace('a', ['1', '2', '3'])).toBe(2)
    expect(second.findPlace('b', ['1', '2', '3'])).toBe(0)
    expect(second.findPlace('a', ['1', '2'])).toBe(0)
    second.savePlace('a')
    expect(second.findPlace('a', ['1', '2', '3'])).toBe(0)
  })

  it('打乱：一个不多一个不少，现在这一条在最前，原列表不变', async () => {
    const { shuffled } = await load()
    const ids = Array.from({ length: 40 }, (_, index) => String(index))
    const mixed = shuffled(ids, '7')
    expect(mixed[0]).toBe('7')
    expect(mixed.toSorted()).toEqual(ids.toSorted())
    expect(mixed).not.toEqual(ids)
    expect(ids[0]).toBe('0')
  })
})

describe('中文朗读', () => {
  it('优先普通话，不选粤语和日语；没有时返回空', async () => {
    const { pickChineseVoice, googleTtsUrl } = await import('../src/data/speech')
    const voice = (lang: string, localService = true) => ({ lang, localService, name: lang, default: false, voiceURI: lang }) as SpeechSynthesisVoice
    expect(pickChineseVoice([voice('ja-JP'), voice('zh-HK'), voice('zh-TW'), voice('zh_CN', false), voice('zh-CN')])!.lang).toBe('zh-CN')
    expect(pickChineseVoice([voice('zh-TW')])!.lang).toBe('zh-TW')
    expect(pickChineseVoice([voice('ja-JP'), voice('zh-HK')])).toBeUndefined()
    expect(googleTtsUrl('结账', 'zh')).toContain('tl=zh-CN&q=')
  })
})
