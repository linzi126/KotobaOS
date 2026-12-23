import { describe, expect, it } from 'vitest'
import { isInflected } from '../src/data/inflect'
import { kanaToRomaji, canonicalRomaji, romajiToKana } from '../src/data/romaji'
import type { Entry } from '../src/data/schema'
import { searchEntries, searchRank } from '../src/data/search'

let order = 0
const word = (text: string, reading = '', meaning = '', extra: Partial<Entry> = {}) => ({
  id: text, kind: 'word', text, reading, meaning, example: '', exampleMeaning: '', note: '', source: '', createdAt: String(1000 + order++), ...extra,
}) as Entry
const list = [
  word('会計', 'かいけい', '结账；会计'), word('会議', 'かいぎ', '会议'), word('食べる', 'たべる', '吃'), word('見る', 'みる', '看'), word('みかん', '', '橘子'),
  word('東京', 'とうきょう', '东京'), word('コーヒー', '', '咖啡'), word('切手', 'きって', '邮票'), word('一致', 'いっち', '一致'), word('病院', 'びょういん', '医院'),
  word('予約', 'よやく', '预约', { example: '会議の前に食べました。' }), word('高い', 'たかい', '贵；高'), word('お会計お願いします', '', '麻烦结账'),
  word('パーティー', '', '聚会'), word('ファイル', '', '文件'), word('こんにちは', '', '你好'), word('新聞', 'しんぶん', '报纸'), word('来る', 'くる', '来'), word('〜てから', '', '……之后'),
]
const find = (query: string) => searchEntries(list, query).map(hit => hit.entry.text)

describe('搜索', () => {
  it('罗马音：各种打法都能找到，打到一半也行', () => {
    for (const [query, text] of [
      ['kaikei', '会計'], ['KAIKEI', '会計'], ['kaik', '会計'], ['かいk', '会計'], ['taberu', '食べる'], ['kitte', '切手'], ['itchi', '一致'], ['icchi', '一致'], ['itti', '一致'],
      ['byouin', '病院'], ['tokyo', '東京'], ['tōkyō', '東京'], ['toukyou', '東京'], ['ko-hi-', 'コーヒー'], ['koohii', 'コーヒー'], ['kohi', 'コーヒー'], ['pa-thi-', ''],
      ['paatii', 'パーティー'], ['fairu', 'ファイル'], ['konnichiwa', 'こんにちは'], ['shimbun', '新聞'], ['sinbun', '新聞'], ['shinbunn', '新聞'], ['tekara', '〜てから'],
    ] as const) expect([query, find(query)[0] ?? '']).toEqual([query, text])
    expect(find('kai').slice(0, 2).sort()).toEqual(['会計', '会議'])
  })

  it('最匹配的在前；只在例句里提到的在最后', () => {
    expect(find('会')).toEqual(['会議', '会計', 'お会計お願いします', 'パーティー', '予約'])
    expect(find('会議')).toEqual(['会議', '予約'])
    expect(searchEntries(list, '会議').at(-1)!.rank).toBe(searchRank.mention)
    expect(find('かいけい')[0]).toBe('会計')
    expect(find('カイケイ')[0]).toBe('会計')
    expect(find('结账')).toEqual(['会計', 'お会計お願いします'])
    expect(find('吃')).toEqual(['食べる'])
    expect(find('  ')).toEqual([])
    expect(find('zzz')).toEqual([])
  })

  it('变形能找到原形，不带出无关的词', () => {
    for (const [query, text] of [
      ['食べました', '食べる'], ['食べまし', '食べる'], ['たべられませんでした', '食べる'], ['tabemashita', '食べる'], ['見て', '見る'], ['予約しました', '予約'],
      ['高かった', '高い'], ['takakunai', '高い'], ['来ます', '来る'], ['きます', '来る'], ['こない', '来る'],
    ] as const) expect([query, find(query)[0]]).toEqual([query, text])
    expect(find('みかん')).toEqual(['みかん'])
    expect(find('食堂')).toEqual([])
  })

  it('活用规则', () => {
    const yes = [['書いた', '書く'], ['行って', '行く'], ['泳いで', '泳ぐ'], ['話せます', '話す'], ['待たない', '待つ'], ['死んだ', '死ぬ'], ['飛ばれる', '飛ぶ'], ['飲んでいる', '飲む'], ['買わなかった', '買う'],
      ['帰ろう', '帰る'], ['勉強しています', '勉強する'], ['勉強できる', '勉強'], ['持ってきた', '持ってくる'], ['よかった', 'いい'], ['静かな', '静か'], ['忙しくて', '忙しい']]
    for (const [form, base] of yes) expect([form, base, isInflected(form!, base!)]).toEqual([form, base, true])
    const no = [['食べる', '食べる'], ['書物', '書く'], ['行列', '行く'], ['みかん', 'みる'], ['つきます', 'つくる'], ['め', 'め']]
    for (const [form, base] of no) expect([form, base, isInflected(form!, base!)]).toEqual([form, base, false])
  })

  it('假名和罗马音互转', () => {
    for (const [kana, romaji] of [['しゃしん', 'shashin'], ['ちょっと', 'chotto'], ['じゅぎょう', 'jugyou'], ['つづく', 'tsuzuku'], ['ふじさん', 'fujisan'], ['チェック', 'chekku'], ['ウィ', 'wi'], ['ほんや', 'honya']]) {
      expect(kanaToRomaji(kana!)).toBe(canonicalRomaji(romaji!))
    }
    expect(['shashin', 'syasin', 'chotto', 'konna', 'kinen', 'ko-hi-'].map(romajiToKana)).toEqual(['しゃしん', 'しゃしん', 'ちょっと', 'こんな', 'きねん', 'こーひー'])
    expect(romajiToKana('qx')).toBe('')
  })

  it('几千条也很快', () => {
    const many = Array.from({ length: 5000 }, (_, index) => word('単語' + index, 'たんご' + 'かきくけこ'[index % 5], '单词'))
    searchEntries(many, 'tango')
    const start = performance.now()
    for (const query of ['t', 'ta', 'tan', 'たんごか', 'tangokimashita']) searchEntries(many, query)
    expect(performance.now() - start).toBeLessThan(1500)
  })
})
