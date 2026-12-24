import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { blankIn, dictationClue, dictationCorrect, dictationDiff, dictationKind, dictationSpeech, dictationStep, dictationTip, fillCorrect, loadDictation, sameWord, pickDictation, recordDictation, withoutAnswer } from '../src/data/dictation'
import { bucketOf, collectReadings, mergeReadings, type IndexRow } from '../src/data/lookup'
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

  it('同一个词的汉字和假名混写都算对，换成别的汉字或读音不同不算', () => {
    const read = (name: string) => JSON.parse(readFileSync('public/lookup/' + name + '.json', 'utf8')) as IndexRow[]
    const index = read('index')
    const table = JSON.parse(readFileSync('public/lookup/kanji.json', 'utf8')) as Record<string, string>
    const same = (answer: string, text: string, reading = '') => {
      const buckets = [...new Set([...(answer + text)].map(char => bucketOf(char, 64)))]
      const found = collectReadings([...index, ...buckets.flatMap(id => read('full-' + String(id).padStart(2, '0')))], answer + ' ' + text)
      return sameWord(answer, { text, reading }, mergeReadings(table, found, [...answer + text]))
    }
    for (const [answer, text, reading] of [
      ['とも言える', 'ともいえる', ''], ['ともいえる', 'とも言える', ''], 
      ['打ちあわせ', '打ち合わせ', 'うちあわせ'], ['打合せ', '打ち合わせ', 'うちあわせ'], ['食べもの', '食べ物', 'たべもの'], ['食べ物', '食べもの', 'たべもの'],
      ['公えん', '公園', 'こうえん'], ['でん車', '電車', 'でんしゃ'], ['学こう', '学校', 'がっこう'], ['れん絡', '連絡', 'れんらく'], ['けん物', '見物', 'けんぶつ'],
      ['頂けますか', 'いただけますか', ''], ['お願いします', 'おねがいします', ''],
    ]) expect(same(answer!, text!, reading), answer + ' / ' + text).toBe(true)
    for (const [answer, text, reading] of [
      ['会形', '会計', 'かいけい'], ['現す', '表す', 'あらわす'], ['とも思える', 'ともいえる', ''], ['言える', 'ともいえる', ''],
      ['打ちあわ', '打ち合わせ', 'うちあわせ'], ['', 'ともいえる', ''], ['予く', '予約', 'よやく'], ['しょ年', '少年', 'しょうねん'], ['会社', '会計', 'かいけい'],
    ]) expect(same(answer!, text!, reading), answer + ' / ' + text).toBe(false)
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

  const later = '2027-01-01T00:00:00.000Z'
  const yoyaku = learned('予約', 1, later, { reading: 'よやく', meaning: '预约', example: '四人で予約したいのですが。', exampleMeaning: '我想预约四位。' })

  it('从哪一步开始：没听写过的看复习进度，旧记录按对错', () => {
    expect(dictationStep(learned('a', 1, later))).toBe(0)
    expect(dictationStep(learned('a', 10, later))).toBe(1)
    expect(dictationStep(learned('a', 60, later), { at: '', ok: false })).toBe(0)
    expect(dictationStep(learned('a', 1, later), { at: '', ok: true })).toBe(1)
    expect(dictationStep(learned('a', 1, later), { at: '', ok: true, step: 2 })).toBe(2)
  })

  it('每一步出对应的题，题型轮流换；缺意思或例句时换成能出的题', () => {
    const last = (kind: 'meaning' | 'recall' | 'listen' | 'fill') => ({ at: '', ok: true, kind })
    expect(dictationKind(yoyaku, 0)).toBe('meaning')
    expect([0, 1].map(turn => dictationKind(yoyaku, 1, undefined, turn))).toEqual(['recall', 'listen'])
    expect(dictationKind(yoyaku, 1, last('recall'))).toBe('listen')
    expect(dictationKind(yoyaku, 1, last('listen'))).toBe('recall')
    expect(dictationKind(yoyaku, 2, last('recall'))).toBe('fill')
    expect(dictationKind(yoyaku, 2, last('listen'))).toBe('fill')
    expect([0, 1].map(turn => dictationKind(yoyaku, 2, last('fill'), turn))).toEqual(['recall', 'listen'])
    expect(dictationKind({ ...yoyaku, example: '' }, 2, last('recall'))).toBe('listen')
    const bare = { ...yoyaku, meaning: '', example: '' }
    for (const step of [0, 1, 2] as const) expect(dictationKind(bare, step)).toBe('listen')
  })

  it('例句挖空：变形也认得；是别的词的一部分、看得到答案或没有中文时不出', () => {
    const blank = (text: string, reading: string, example: string, exampleMeaning = '译文') => blankIn({ text, reading, meaning: '', example, exampleMeaning })?.parts
    expect(blankIn(yoyaku)).toEqual({ parts: ['四人で', 'したいのですが。'], form: '予約' })
    expect(blank('食べる', 'たべる', '朝ご飯を食べました。')).toEqual(['朝ご飯を', 'ました。'])
    expect(blank('書く', 'かく', '手紙を書いた。')).toEqual(['手紙を', 'いた。'])
    expect(blank('日', 'ひ', '日曜日に会う。')).toBeUndefined()
    expect(blank('もう', 'もう', 'そう申します。もうすぐ着く。')).toBeUndefined()
    expect(blank('もう', 'もう', 'もう食べた。')).toEqual(['', '食べた。'])
    expect(blank('カード', 'カード', 'クレジットカードで払う。')).toBeUndefined()
    expect(blank('予約', 'よやく', '予約（よやく）する。')).toBeUndefined()
    expect(blank('予約', 'よやく', '予約')).toBeUndefined()
    expect(blank('予約', 'よやく', '予約する。', '')).toBeUndefined()
    expect(blank('会議', 'かいぎ', '予約する。')).toBeUndefined()
  })

  it('填空：原形和句子里的写法都算对，汉字假名都行', () => {
    const taberu = learned('食べる', 1, later, { reading: 'たべる', meaning: '吃', example: '朝ご飯を食べました。' })
    for (const answer of ['食べる', 'たべる', '食べ', 'たべ']) expect(fillCorrect(answer, taberu)).toBe(true)
    for (const answer of ['', '飲む', '食']) expect(fillCorrect(answer, taberu)).toBe(false)
    expect(fillCorrect('よやく', yoyaku)).toBe(true)
  })

  it('提示写明几个假名和开头；中文里带的日语原文先遮住', () => {
    expect(dictationClue(yoyaku)).toBe('3 个假名，「よ」开头')
    expect(dictationClue({ text: 'お会計', reading: '' })).toBe('3 个字，「お」开头')
    expect(withoutAnswer('预约（予約する）', yoyaku)).toBe('预约（＿＿する）')
  })

  it('听写记录存在本机，内容损坏时当作没有', () => {
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value) })
    recordDictation('a', false, 'meaning', 0, now)
    recordDictation('b', true, 'recall', 1, now)
    recordDictation('c', false, 'fill', 2, now)
    recordDictation('d', true, 'fill', 2, now)
    const at = now.toISOString()
    // 答对进一步，答错退一步，到头为止。
    expect(loadDictation()).toEqual({
      a: { at, ok: false, kind: 'meaning', step: 0 }, b: { at, ok: true, kind: 'recall', step: 2 },
      c: { at, ok: false, kind: 'fill', step: 1 }, d: { at, ok: true, kind: 'fill', step: 2 },
    })
    store.set('kotoba-dictation', '{坏')
    expect(loadDictation()).toEqual({})
  })
})
