export type Tag = { id: string; dimension: string; label: string; parentId: string | null; aliases: string[] }
type Entry = [id: string, label: string, parent?: string, aliases?: string[]]
const standard: Record<string, Entry[]> = {
  scene: [
    ['daily', '日常生活'], ['restaurant', '餐厅', 'daily', ['居酒屋']], ['ordering', '点餐', 'restaurant'],
    ['ingredients', '食材名称', 'restaurant'], ['cooking', '料理方式', 'restaurant'], ['taste', '味道与口感', 'restaurant'],
    ['service', '餐具与服务', 'restaurant'], ['payment', '预约与结账', 'restaurant'],
    ['work', '职场办公', undefined, ['职场', '工作']], ['meeting', '商务会议', 'work', ['会议']],
    ['mail', '商务邮件', 'work', ['邮件']], ['requirements', '需求分析', 'work'], ['design', '系统设计', 'work'],
    ['development', '开发工作', 'work'], ['testing', '测试', 'work'], ['incident', '故障处理', 'work'],
    ['social', '人际交往', 'daily'], ['shopping', '购物', 'daily'], ['medical', '医院', 'daily', ['就医']],
    ['pharmacy', '药局', 'medical'], ['school', '学校', 'daily'], ['family', '家庭', 'daily'], ['parenting', '育儿', 'family'],
    ['bank', '银行', 'daily'], ['government', '行政手续', 'daily'], ['transport', '交通出行', 'daily'],
    ['travel', '旅游', 'transport'], ['cars', '汽车', 'transport'], ['housing', '住宅', 'daily'],
    ['sports', '体育活动', 'daily'], ['fun', '休闲娱乐', 'daily'],
  ],
  domain: [
    ['it', 'IT', undefined, ['信息技术']], ['dev', '软件开发', 'it'], ['ops', '系统运维', 'it', ['运维']],
    ['ai', '人工智能', 'it'], ['science', '科技'], ['economics', '经济'], ['finance', '金融'],
    ['investment', '投资', 'finance'], ['health', '医疗'], ['education', '教育'], ['food', '美食'],
    ['politics', '政治'], ['society', '社会'], ['law', '法律'], ['culture', '文化'], ['environment', '环境'],
    ['sports', '体育'], ['entertainment', '娱乐'],
  ],
  register: [
    ['spoken', '口语'], ['written', '书面语'], ['formal', '正式表达'], ['informal', '非正式表达'],
    ['business', '商务用语'], ['news', '新闻用语'], ['polite', '敬语', undefined, ['礼貌表达']],
    ['respect', '尊敬語', 'polite'], ['humble', '謙譲語', 'polite'], ['courteous', '丁寧語', 'polite'],
    ['specialized', '专业术语'], ['natural', '地道表达'],
  ],
  structure: [
    ['noun', '名词'], ['verb', '动词'], ['adjective', '形容词'], ['adverb', '副词'],
    ['native', '和語'], ['sino', '漢語'], ['loan', '外来語'], ['mixed', '混種語'],
    ['compound', '复合动词', 'verb'], ['idiom', '惯用语'], ['sound', '拟声词'],
    ['mimetic', '拟态词'], ['collocation', '固定搭配'], ['grammar', '语法'],
  ],
  priority: [
    ['frequent', '高频'], ['common', '常用'], ['rare', '低频'], ['personal', '个人高频遇见'],
    ['forgetting', '容易遗忘'], ['focus', '重点掌握'], ['practical', '实际运用需求高'],
  ],
  source: [
    ['todaii', 'Todaii Japanese', undefined, ['Todaii']], ['moji', 'MOJi辞典'], ['yahoo', 'Yahoo新闻'],
    ['work', '工作来源'], ['conversation', '日常对话'], ['sign', '广告牌'], ['book', '书籍'],
    ['video', '视频'], ['chatgpt', 'ChatGPT'], ['manual', '手动输入'], ['other', '其他来源'],
  ],
}

export const tagDimensions = {
  scene: '场景', domain: '领域', register: '风格', structure: '语言结构', priority: '学习优先级', source: '来源',
}

export const taxonomy: Tag[] = Object.entries(standard).flatMap(([dimension, entries]) =>
  entries.map(([id, label, parent, aliases = []]) => ({
    id: dimension + ':' + id, dimension, label, parentId: parent ? dimension + ':' + parent : null, aliases,
  })))

const contextRules: [RegExp, string[]][] = [
  [/切り戻|障害対応|デプロイ|サーバ|運维|運用監視/u, ['IT', '系统运维', '职场办公', '专业术语']],
  [/お通し|居酒屋|ご注文|お会計|餐厅/u, ['日常生活', '餐厅', '美食']],
  [/オーダー|ご注文|点餐/u, ['点餐']],
  [/お会計|予約席/u, ['预约与结账']],
  [/会議|会议/u, ['职场办公', '商务会议']],
  [/メール|邮件/u, ['职场办公', '商务邮件']],
  [/病院|診察|就医/u, ['日常生活', '医院']],
  [/処方箋|調剤|薬局/u, ['药局', '医疗']],
  [/保育園|育児|育儿/u, ['育儿']],
  [/振込|口座開設|預金/u, ['银行', '金融']],
  [/住民票|在留カード|転入届/u, ['行政手续']],
  [/乗り換え|改札|定期券/u, ['交通出行']],
  [/ユニットテスト|プルリクエスト|ソースコード/u, ['开发工作', '软件开发']],
  [/機械学習|生成AI|大規模言語モデル/iu, ['人工智能']],
]
const sourceRules: [RegExp, string][] = [
  [/todaii/iu, 'Todaii Japanese'], [/moji/iu, 'MOJi辞典'], [/yahoo/iu, 'Yahoo新闻'],
  [/仕事|職場|工作/u, '工作来源'], [/chatgpt/iu, 'ChatGPT'], [/广告牌|看板/u, '广告牌'],
  [/日常对话|日常会話/u, '日常对话'], [/書籍|书籍/u, '书籍'], [/動画|视频/u, '视频'],
]

export function suggestTags(expression: string, source: string, kind: string) {
  const suggestions: Record<string, number> = {}
  for (const [pattern, labels] of contextRules) {
    if (pattern.test(expression + ' ' + source)) for (const label of labels) suggestions[label] = .7
  }
  for (const [pattern, label] of sourceRules) {
    if (pattern.test(source)) suggestions[label] = .95
  }
  if (!source.trim()) suggestions['手动输入'] = .95
  if (kind === 'grammar') suggestions['语法'] = .85
  if (kind === 'honorific') suggestions['敬语'] = .85
  return suggestions
}
