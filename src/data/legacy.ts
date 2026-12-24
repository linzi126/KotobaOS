// 把旧版（v1 数据格式）的知识库转换为新版的场景、表达和复习记录。
// 纯函数：数据库升级和导入旧备份共用同一套规则。旧表本身不删除、不修改。
import { cardSchema, entrySchema, reviewSchema, sceneSchema, type Entry, type ReviewLog, type Scene } from './schema'
import { newCard } from './srs'

type Row = Record<string, unknown>
export type LegacyTables = Partial<Record<'knowledge' | 'meanings' | 'examples' | 'encounters' | 'tags' | 'knowledgeTags' | 'cards' | 'reviews', Row[]>>

/** 场景 ID 统一为 scene-<旧标签 ID>，新用户的默认场景也用同一套 ID，迁移后不会重复。 */
export function sceneIdFor(tagId: string) { return 'scene-' + tagId }

/** 旧版内置场景标签（只有被使用过的标签才写入旧库，所以这里保留一份标签名）。 */
const builtinSceneTags: [id: string, label: string, parent?: string][] = [
  ['daily', '日常生活'], ['restaurant', '餐厅', 'daily'], ['ordering', '点餐', 'restaurant'],
  ['ingredients', '食材名称', 'restaurant'], ['cooking', '料理方式', 'restaurant'], ['taste', '味道与口感', 'restaurant'],
  ['service', '餐具与服务', 'restaurant'], ['payment', '预约与结账', 'restaurant'],
  ['work', '职场办公'], ['meeting', '商务会议', 'work'], ['mail', '商务邮件', 'work'], ['requirements', '需求分析', 'work'],
  ['design', '系统设计', 'work'], ['development', '开发工作', 'work'], ['testing', '测试', 'work'], ['incident', '故障处理', 'work'],
  ['social', '人际交往', 'daily'], ['shopping', '购物', 'daily'], ['medical', '医院', 'daily'], ['pharmacy', '药局', 'medical'],
  ['school', '学校', 'daily'], ['family', '家庭', 'daily'], ['parenting', '育儿', 'family'], ['bank', '银行', 'daily'],
  ['government', '行政手续', 'daily'], ['transport', '交通出行', 'daily'], ['travel', '旅游', 'transport'], ['cars', '汽车', 'transport'],
  ['housing', '住宅', 'daily'], ['sports', '体育活动', 'daily'], ['fun', '休闲娱乐', 'daily'],
]

const icons: Record<string, string> = {
  'scene:daily': '日', 'scene:restaurant': '食', 'scene:work': '仕', 'scene:meeting': '会', 'scene:mail': '文', 'scene:requirements': '要',
  'scene:design': '設', 'scene:development': '技', 'scene:testing': '試', 'scene:incident': '障', 'scene:social': '話', 'scene:shopping': '買',
  'scene:medical': '医', 'scene:school': '学', 'scene:family': '家', 'scene:bank': '銀', 'scene:government': '役', 'scene:transport': '駅',
  'scene:housing': '住', 'scene:sports': '動', 'scene:fun': '遊', 'scene:colleague': '談', 'scene:news': '報',
}
/** 旧版场景数据里存的是表情，现在只存一个字。 */
const oldIcons: Record<string, string> = {
  '🌤️': '日', '🍜': '食', '💼': '仕', '🗣️': '会', '✉️': '文', '📝': '要', '📐': '設', '💻': '技', '🧪': '試', '🚨': '障', '💬': '話',
  '🛍️': '買', '🏥': '医', '🏫': '学', '👨‍👩‍👧': '家', '🏦': '銀', '🏛️': '役', '🚃': '駅', '🏠': '住', '⚽': '動', '🎮': '遊', '☕': '談', '📰': '報',
}
export const plainIcon = (icon: string) => icon === '📁' ? '' : oldIcons[icon] ?? icon
const groupNames: Record<string, string> = { 'scene:daily': '生活', 'scene:work': '职场' }

export function sceneIcon(tagId: string) { return icons[tagId] ?? '' }

/** 新用户的默认场景。 */
export const defaultScenes: { tag: string; name: string; group: string }[] = [
  { tag: 'scene:restaurant', name: '餐厅', group: '生活' },
  { tag: 'scene:shopping', name: '购物', group: '生活' },
  { tag: 'scene:medical', name: '医院・药局', group: '生活' },
  { tag: 'scene:bank', name: '银行・金融', group: '生活' },
  { tag: 'scene:government', name: '区役所・手续', group: '生活' },
  { tag: 'scene:transport', name: '交通出行', group: '生活' },
  { tag: 'scene:housing', name: '租房・住宅', group: '生活' },
  { tag: 'scene:family', name: '育儿・家庭', group: '生活' },
  { tag: 'scene:social', name: '寒暄・人际', group: '生活' },
  { tag: 'scene:meeting', name: '会议', group: '职场' },
  { tag: 'scene:mail', name: '邮件・文书', group: '职场' },
  { tag: 'scene:development', name: 'IT 技术', group: '职场' },
  { tag: 'scene:colleague', name: '同事闲聊', group: '职场' },
  { tag: 'scene:news', name: '新闻', group: '媒体' },
]

const text = (value: unknown) => typeof value === 'string' ? value.trim() : ''
const list = (value: unknown) => Array.isArray(value) ? value.map(text).filter(Boolean) : []
const unique = (values: string[]) => [...new Set(values.filter(Boolean))]
const clip = (value: string, max: number) => [...value].slice(0, max).join('')
const isoDate = (value: unknown) => typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : ''

export function convertLegacy(tables: LegacyTables, now = new Date()) {
  const rows = (name: keyof LegacyTables) => tables[name] ?? []
  const timestamp = now.toISOString()
  const byItem = (name: keyof LegacyTables) => {
    const map = new Map<string, Row[]>()
    for (const row of rows(name)) {
      const key = text(row.itemId)
      if (key) map.set(key, [...(map.get(key) ?? []), row])
    }
    return map
  }

  // —— 场景：旧标签的第二层（如「日常生活 → 餐厅」）成为场景，更深层归并到第二层，第一层成为分组。
  const tagRows = new Map<string, { label: string; parentId: string | null }>()
  for (const [id, label, parent] of builtinSceneTags) tagRows.set('scene:' + id, { label, parentId: parent ? 'scene:' + parent : null })
  for (const tag of rows('tags')) {
    if (tag.dimension !== 'scene' || !text(tag.id) || !text(tag.label)) continue
    tagRows.set(text(tag.id), { label: text(tag.label), parentId: text(tag.parentId) || null })
  }
  function path(tagId: string) {
    const chain: string[] = []
    for (let node: string | null = tagId; node && tagRows.has(node) && !chain.includes(node); node = tagRows.get(node)!.parentId) chain.unshift(node)
    return chain
  }
  const scenes = new Map<string, Scene>()
  function sceneFor(tagId: string) {
    const chain = path(tagId)
    if (!chain.length) return undefined
    const root = chain[0]
    const target = chain[1] ?? root
    const id = sceneIdFor(target)
    if (!scenes.has(id)) {
      const rootLabel = tagRows.get(root)!.label
      const scene = sceneSchema.safeParse({
        id, name: clip(tagRows.get(target)!.label, 40), icon: sceneIcon(target), group: clip(groupNames[root] ?? rootLabel, 20),
        order: scenes.size, note: '', createdAt: timestamp, updatedAt: timestamp,
      })
      if (!scene.success) return undefined
      scenes.set(id, scene.data)
    }
    return id
  }

  const meanings = byItem('meanings')
  const examples = byItem('examples')
  const encounters = byItem('encounters')
  const itemTags = byItem('knowledgeTags')
  const cards = byItem('cards')
  const reviewsByCard = new Map<string, Row[]>()
  for (const review of rows('reviews')) {
    const key = text(review.cardId)
    if (key) reviewsByCard.set(key, [...(reviewsByCard.get(key) ?? []), review])
  }

  const entries: Entry[] = []
  const reviews: ReviewLog[] = []
  let skipped = 0
  for (const item of rows('knowledge')) {
    const id = text(item.id)
    const expression = text(item.expression)
    if (!id || !expression) { skipped++; continue }
    const senses = meanings.get(id) ?? []
    const zh = unique([text(item.zh), ...senses.map(sense => text(sense.zh))])
    const ja = unique([text(item.ja), ...senses.map(sense => text(sense.ja))])
    // 只保留中文和日文释义；英文义项不再导入，没有中文的词之后用 AI 聊天补。
    const meaning = zh.length ? zh.join('；') : ja.length ? ja.join('；') : ''

    const firstExample = (examples.get(id) ?? []).find(row => text(row.ja))
    const contexts = [text(item.context), text(item.original), ...(encounters.get(id) ?? []).map(row => text(row.context))]
    const context = contexts.find(value => value && value !== expression) ?? ''
    const example = firstExample ? text(firstExample.ja) : context
    const exampleMeaning = firstExample ? text(firstExample.zh) : ''

    const notes = [text(item.notes)]
    if (list(item.collocations).length) notes.push('搭配：' + list(item.collocations).join('、'))
    if (list(item.synonyms).length) notes.push('近义：' + list(item.synonyms).join('、'))
    if (list(item.antonyms).length) notes.push('反义：' + list(item.antonyms).join('、'))

    const sceneIds = unique((itemTags.get(id) ?? []).map(link => sceneFor(text(link.tagId)) ?? ''))
    const itemCards = cards.get(id) ?? []
    const chosen = itemCards.find(card => card.mode === 'recall') ?? itemCards[0]
    const parsedCard = cardSchema.safeParse(chosen?.state)
    const createdAt = isoDate(item.createdAt) || timestamp
    const card = parsedCard.success ? parsedCard.data : newCard(new Date(createdAt))

    const kind = item.kind === 'word' ? 'word' : item.kind === 'context' ? 'sentence' : 'phrase'
    const entry = entrySchema.safeParse({
      id, kind, text: clip(expression, 500), reading: clip(text(item.kana), 1000), meaning: clip(meaning, 1000),
      example: clip(example, 1000), exampleMeaning: clip(exampleMeaning, 1000), note: clip(notes.filter(Boolean).join('\n'), 2000),
      source: clip(text(item.source), 200), sceneIds, starred: item.favorite === true, card, due: card.due,
      createdAt, updatedAt: isoDate(item.updatedAt) || createdAt,
    })
    if (!entry.success) { skipped++; continue }
    entries.push(entry.data)

    if (chosen && parsedCard.success) {
      for (const review of reviewsByCard.get(text(chosen.id)) ?? []) {
        const before = cardSchema.safeParse(review.snapshot)
        const log = reviewSchema.safeParse({
          id: text(review.id), entryId: id, rating: review.rating, mode: 'legacy',
          before: before.success ? before.data : card, createdAt: review.createdAt,
        })
        if (log.success) reviews.push(log.data)
      }
    }
  }
  return { scenes: [...scenes.values()], entries, reviews, skipped }
}
