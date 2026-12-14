// 离线场景推测：按常见用语把表达归到默认场景。只是建议，确认前可以改。
import { sceneIdFor } from './legacy'

const rules: [RegExp, string][] = [
  [/会計|注文|予約|お通し|居酒屋|メニュー|おすすめ|お冷|おかわり|取り皿|食べ放題|飲み放題|お箸|テイクアウト|店内/u, 'scene:restaurant'],
  [/レジ|袋|ポイントカード|試着|サイズ|割引|セール|返品|交換|免税|領収書|在庫|売り場/u, 'scene:shopping'],
  [/病院|診察|処方|薬|保険証|症状|熱|痛|咳|受付|予約票|検査|注射|アレルギー|薬局|副作用/u, 'scene:medical'],
  [/振込|振り込|口座|預金|通帳|暗証番号|引き落とし|残高|ローン|利息|ATM|送金|入金|出金/u, 'scene:bank'],
  [/住民票|在留カード|転入|転出|マイナンバー|区役所|市役所|届出|申請|手続き|印鑑|年金|税金|確定申告/u, 'scene:government'],
  [/乗り換え|改札|定期券|運賃|切符|終電|遅延|各駅|快速|ホーム|タクシー|運転|ICカード/u, 'scene:transport'],
  [/家賃|敷金|礼金|管理費|契約更新|大家|不動産|内見|間取り|退去|引っ越し|ゴミ出し/u, 'scene:housing'],
  [/保育園|幼稚園|育児|お迎え|連絡帳|離乳食|予防接種|子ども|子供|授業参観|PTA/u, 'scene:family'],
  [/議事録|会議|アジェンダ|資料|共有|進捗|打ち合わせ|検討|合意|決定事項|ミーティング/u, 'scene:meeting'],
  [/お世話になっております|取り急ぎ|ご確認|ご査収|恐れ入りますが|よろしくお願い(?:いた)?します|添付|メール|宛先|返信|敬具/u, 'scene:mail'],
  [/デプロイ|サーバ|障害|バグ|仕様|実装|テスト|リリース|リポジトリ|プルリク|インフラ|データベース|API|設計|運用/iu, 'scene:development'],
  [/首相|政府|株価|為替|発表|記者会見|速報|経済|選挙|事件|容疑者|報道/u, 'scene:news'],
  [/お疲れ様|飲み会|週末|休み|最近どう|ランチ/u, 'scene:colleague'],
  [/はじめまして|お久しぶり|お元気|よろしく|すみません|ありがとう|恐れ入ります|失礼します/u, 'scene:social'],
]

/** 返回推测的场景 ID（只返回当前存在的场景）。 */
export function guessScenes(text: string, existing: Set<string>) {
  const ids: string[] = []
  for (const [pattern, tag] of rules) {
    const id = sceneIdFor(tag)
    if (pattern.test(text) && existing.has(id) && !ids.includes(id)) ids.push(id)
    if (ids.length >= 2) break
  }
  return ids
}
