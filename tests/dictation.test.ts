import { afterEach, describe, expect, it, vi } from 'vitest'
import { dictationCorrect, dictationDiff, dictationSpeech, dictationTip, loadDictation, pickDictation, recordDictation } from '../src/data/dictation'
import type { Entry } from '../src/data/schema'
import { newCard } from '../src/data/srs'

const now = new Date('2026-12-22T10:00:00.000Z')
const learned = (id: string, stability: number, due: string, extra: Partial<Entry> = {}): Entry => ({
  id, kind: 'word', text: id, reading: '', meaning: '', example: '', exampleMeaning: '', note: '', source: '', sceneIds: [], starred: false,
  card: { ...newCard(now), state: 2, stability, due }, due, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', ...extra,
})
const kaikei = { text: '会計', reading: 'かいけい' }

describe('单词听写', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('汉字、平假名、片假名都算对，空白和写错不算', () => {
    for (const answer of ['会計', 'かいけい', 'カイケイ', ' かいけい ']) expect(dictationCorrect(answer, kaikei)).toBe(true)
    for (const answer of ['', ' ', 'かいけ', '会社']) expect(dictationCorrect(answer, kaikei)).toBe(false)
    expect(dictationCorrect('こーひー', { text: 'コーヒー', reading: '' })).toBe(true)
  })

  it('只差促音、清浊或长音时说明原因，其他错误不乱猜', () => {
    expect(dictationTip('きて', { text: '切手', reading: 'きって' })).toContain('促音')
    expect(dictationTip('かっこう', { text: '学校', reading: 'がっこう' })).toContain('清音和浊音')
    expect(dictationTip('よやく', { text: '会計', reading: 'かいけい' })).toBe('')
    expect(dictationTip('びょいん', { text: '病院', reading: 'びょういん' })).toContain('长音')
    expect(dictationTip('こひ', { text: 'コーヒー', reading: '' })).toContain('长音')
    expect(dictationTip('会社', kaikei)).toBe('')
    expect(dictationTip('かいけい', kaikei)).toBe('')
  })

  it('对照读音，只标出没写对的假名', () => {
    const off = (answer: string, entry: { text: string; reading: string }) => dictationDiff(answer, entry)?.filter(part => !part.ok).map(part => part.char).join('')
    expect(off('きて', { text: '切手', reading: 'きって' })).toBe('っ')
    expect(off('かつこう', { text: '学校', reading: 'がっこう' })).toBe('がっ')
    expect(off('こひー', { text: 'コーヒー', reading: '' })).toBe('ー')
    expect(dictationDiff('会社', kaikei)).toBeUndefined()
  })

  it('单词念假名，短语念原文', () => {
    expect(dictationSpeech({ kind: 'word', ...kaikei })).toBe('かいけい')
    expect(dictationSpeech({ kind: 'word', text: 'メニュー', reading: '' })).toBe('メニュー')
    expect(dictationSpeech({ kind: 'phrase', text: '今日は', reading: 'きょうは' })).toBe('今日は')
  })

  it('先听上次听错的，再是到期的、没听过的（不牢的在前）、听过的；不出句子', () => {
    const later = '2027-01-01T00:00:00.000Z'
    const list = [
      learned('heard', 1, later), learned('solid', 50, later), learned('weak', 2, later),
      learned('due', 9, '2026-12-22T09:00:00.000Z'), learned('wrong', 90, later), learned('文です。', 1, later, { kind: 'sentence' }),
    ]
    const history = { wrong: { at: '2026-12-21T00:00:00.000Z', ok: false }, heard: { at: '2026-12-20T00:00:00.000Z', ok: true } }
    expect(pickDictation(list, 10, history, now).map(entry => entry.id)).toEqual(['wrong', 'due', 'weak', 'solid', 'heard'])
    expect(pickDictation(list, 2, history, now)).toHaveLength(2)
    // 到期后刚听写对过，不马上再出。
    expect(pickDictation(list, 10, { due: { at: '2026-12-22T09:30:00.000Z', ok: true } }, now).at(-1)?.id).toBe('due')
  })

  it('听写记录存在本机，内容损坏时当作没有', () => {
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value) })
    recordDictation('a', false, now)
    recordDictation('b', true, now)
    expect(loadDictation()).toEqual({ a: { at: now.toISOString(), ok: false }, b: { at: now.toISOString(), ok: true } })
    store.set('kotoba-dictation', '{坏')
    expect(loadDictation()).toEqual({})
  })
})
