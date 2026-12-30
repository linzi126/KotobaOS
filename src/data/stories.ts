// 场景文章：把一个场景里收录的表达，写进一篇日本人在这个场景真实会读到或说到的文章。
// 和 AI 聊天补全一样，应用只生成提示词、校验用户粘贴回来的回复，自己不发出网络请求。
// 新收录的表达不断加入：最新一篇不满 storyLimit 条时改写这一篇，满了就写新的一篇。
import { z } from 'zod'
import { extractJson, noteLines } from './chat-ai'
import { db, type KotobaDB } from './db'
import { formatsFor } from './reading-context'
import { formIn, type Part } from './reader'
import { storyLimit, storySchema, type Entry, type Scene, type Story } from './schema'
import { normalized } from './search-keys'

const text = z.preprocess(value => (typeof value === 'string' ? value : value == null ? '' : String(value)), z.string())
const replySchema = z.object({
  title: text,
  genre: text.default(''),
  body: text,
  translation: text.default(''),
  uses: z.array(z.object({ text, form: text.default('') }).catch({ text: '', form: '' })).optional().catch([]).default([]),
  skipped: z.array(z.object({ text, reason: text.default('') }).catch({ text: '', reason: '' })).optional().catch([]).default([]),
})

/** 这条表达在正文里出现的写法；没有出现时返回空。AI 报告的写法也要能在正文里找到，并且和原表达对得上。 */
export function findForm(body: string, entry: Pick<Entry, 'text' | 'reading'>, reported = '') {
  if (body.includes(entry.text)) return entry.text
  const form = reported.trim()
  const base = formIn(form, entry.text)
  const kana = entry.reading && [...form].length >= 2 && normalized(form).startsWith(normalized(entry.reading).slice(0, Math.max(2, entry.reading.length - 1)))
  if (form && body.includes(form) && (base || kana)) return form
  return formIn(body, entry.text)
}

/** 一篇文章用上了哪些表达。表达被删掉的不算。 */
export function coverage(story: Pick<Story, 'sceneId' | 'body' | 'entryIds' | 'uses' | 'skipped'>, entries: Map<string, Entry>) {
  const used = new Map<string, string>()
  const missing: Entry[] = []
  for (const id of story.entryIds) {
    const entry = entries.get(id)
    if (!entry || !entry.sceneIds.includes(story.sceneId)) continue
    const reported = story.uses.find(use => use.entryId === id)?.form ?? ''
    const form = story.skipped.some(item => item.entryId === id) ? '' : findForm(story.body, entry, reported)
    if (form) used.set(id, form)
    else missing.push(entry)
  }
  const reasons = new Map(story.skipped.map(item => [item.entryId, item.reason]))
  return { used, missing, total: used.size + missing.length, reasons }
}

// 旧备份的个人原文仍可在管理页阅读，但不参加 AI 覆盖统计，也不作为续写素材。
export const isManagedStory = (story: Pick<Story, 'genre'>) => !story.genre.trim().startsWith('自写 · ')

/** 场景里还没有写进任何文章的表达，按收录时间排列。 */
export function pendingEntries(sceneEntries: Entry[], stories: Story[]) {
  const byId = new Map(sceneEntries.map(entry => [entry.id, entry]))
  const covered = new Set(stories.filter(isManagedStory).flatMap(story => [...coverage(story, byId).used.keys()]))
  return sceneEntries.filter(entry => !covered.has(entry.id)).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

export type StoryPlan = { story?: Story; add: Entry[]; keep: Entry[] }

/**
 * 下一步要做什么：最新一篇还有空位就改写它，把新表达加进去；
 * 没有文章或最新一篇满了就写新的一篇。
 */
export function nextPlan(sceneEntries: Entry[], stories: Story[], pending = pendingEntries(sceneEntries, stories)): StoryPlan {
  if (!pending.length) return { add: [], keep: [] }
  const latest = stories.filter(isManagedStory).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1)
  const byId = new Map(sceneEntries.map(entry => [entry.id, entry]))
  if (latest && latest.entryIds.length < storyLimit
      && coverage(latest, byId).used.size === latest.entryIds.length) {
    const keep = latest.entryIds.map(id => byId.get(id)).filter((entry): entry is Entry => Boolean(entry))
    return { story: latest, keep, add: pending.slice(0, storyLimit - latest.entryIds.length) }
  }
  return { add: pending.slice(0, storyLimit), keep: [] }
}

function wordLine(entry: Entry, index: number) {
  const detail = [entry.reading && entry.reading !== entry.text ? entry.reading : '', entry.meaning].filter(Boolean).join('，')
  return `${index + 1}. ${entry.text}${detail ? `（${detail}）` : ''}`
}

/** 要加进去的表达附上收录时准备好的素材：词条例句和 AI 补全的场景句。 */
function materialLine(entry: Entry, index: number) {
  const material = [entry.example, ...noteLines(entry.note, '场景句').map(item => item.ja)]
    .map(value => value.trim()).filter((value, i, all) => value && value !== entry.text && all.indexOf(value) === i).slice(0, 2)
  return wordLine(entry, index) + material.map(value => '\n   素材：' + value).join('')
}

export function storyPrompt(scene: Pick<Scene, 'name' | 'group' | 'note'>, plan: StoryPlan, entries: Map<string, Entry>, genre = '', task = '', previous: string[] = []) {
  const words = [...plan.keep, ...plan.add]
  const lines = [
    '你是在日本生活和工作多年的日语母语编辑，熟悉日本人在职场、生活、学校等场合真实使用的日语。',
    `场景：${scene.group} · ${scene.name}${scene.note ? `（${scene.note}）` : ''}`,
    '',
  ]
  if (plan.story) {
    const { used } = coverage(plan.story, entries)
    lines.push(
      '下面是之前为这个场景写的文章。请在保留原有内容、人物和结构的基础上修改，把新的表达自然地加进去：可以增加段落或改写句子，但原来用到的表达要继续保留。',
      '',
      `标题：${plan.story.title}`,
      '正文：',
      plan.story.body,
      '',
      '原来已经在用、需要保留的表达：',
      plan.keep.filter(entry => used.has(entry.id)).map(wordLine).join('\n') || '（无）',
      '',
      '这次要加进去的表达：',
      plan.add.map(materialLine).join('\n'),
    )
  } else {
    lines.push('请写一个实际会使用的日语片段，自然地用上下面的表达：', words.map(materialLine).join('\n'))
  }
  lines.push(
    '',
    '要求：',
    '- 先根据所收录的词义判断日本当地的具体情境：谁在什么地方、面向谁、要解决什么问题。标题简明体现用途，正文直接呈现成品。',
    ...(task.trim() ? ['- 具体用途：' + task.trim()] : []),
    ...(previous.length ? ['- 已有形式：' + previous.join('、') + '。更换使用目的和载体，练习同一表达在另一种场合的用法。'] : []),
    plan.story ? '- 延续原文的体裁和对象。' : genre.trim() ? `- 请写成「${genre.trim()}」，遵循这种形式在日本的实际写法。` :
      `- 根据任务选最自然的载体，可参考${formatsFor(scene.name).slice(0, 4).join('、')}，也可以采用任何其他合适的形式。仅在需要两人实际交谈时才写对话。`,
    '- 依照日语母语者的阅读习惯安排信息。公告可用标题和条目，表格用逐行的字段和值，便条可以只有一句，特殊用法要有具体使用情境和语气区别。',
    '- 只写完成任务必要的内容，不凑字数。短讯、记录、清单不必编故事或添加说话人。用词和敬语符合双方关系。',
    '- 每个表达都要放在日本人实际会这样说的语境里，语气、敬语程度和搭配符合真实使用；可以按语法变形（例如 見直す → 見直した）。',
    '- 「素材」是收录时准备的句子，可以直接用、改写或不用，以全文连贯自然为准。',
    '- 某个表达放进这个场景实在不自然时，不要硬塞，写进 skipped 并用中文说明原因。',
    '- 不要编造真实存在的公司、人物、新闻事件、数字或统计；人名用常见的姓（田中、佐藤），公司用「弊社」「A社」之类。',
    '- 不要教材腔，不要为了凑词堆砌句子。',
    '- genre 填写具体形式。body 用换行分隔段落或条目，保留表头和字段名。仅对话按说话人分行。',
    '- translation：和正文逐段对应的简体中文翻译，同样用换行分段。',
    '- uses：正文里用到的每个表达，text 原样抄写上面列出的表达，form 是它在正文里出现时的原样写法（必须能在正文里原样找到）。',
    '',
    '只回复一个 JSON 代码块，不要其他文字，格式如下：',
    '```json',
    '{"title":"","genre":"","body":"","translation":"","uses":[{"text":"","form":""}],"skipped":[{"text":"","reason":""}]}',
    '```',
  )
  return lines.join('\n')
}

/** 校验 AI 的回复，生成要保存的文章。plan.story 存在时是改写那一篇。 */
export function parseStoryReply(reply: string, sceneId: string, plan: StoryPlan, now = new Date()): Story {
  const parsed = replySchema.safeParse(extractJson(reply))
  if (!parsed.success) throw new Error('回复格式不对：需要 title、body 等字段。')
  const data = parsed.data
  if (!isManagedStory(data)) throw new Error('请在 genre 中填写实际读物形式。')
  if (!data.body.trim()) throw new Error('回复里没有正文（body）。')
  const words = [...plan.keep, ...plan.add]
  const find = (value: string) => {
    const key = normalized(value)
    return key ? words.find(entry => normalized(entry.text) === key || (entry.reading && normalized(entry.reading) === key)) : undefined
  }
  const pairs = <T extends { text: string }, V>(items: T[], make: (entry: Entry, item: T) => V) => {
    const seen = new Set<string>()
    return items.flatMap(item => {
      const entry = find(item.text)
      if (!entry || seen.has(entry.id)) return []
      seen.add(entry.id)
      return [make(entry, item)]
    })
  }
  const body = data.body.trim().slice(0, 10000)
  const uses = pairs(data.uses, (entry, item) => ({ entryId: entry.id, form: item.form.trim().slice(0, 100) }))
  // 保存跳过的原因；覆盖率和下一轮计划只认正文中实际匹配的表达。
  const isUsed = (entry: Entry) => Boolean(findForm(body, entry, uses.find(use => use.entryId === entry.id)?.form))
  if (plan.keep.some(entry => !isUsed(entry))) throw new Error('改写遗漏了原有表达，原文已保留。请补齐后再保存。')
  if (!plan.add.some(isUsed)) throw new Error('正文里没有找到这个场景收录的表达，请确认复制的是这次的回复。')
  const skipped = pairs(data.skipped, (entry, item) => ({ entryId: entry.id, reason: item.reason.trim().slice(0, 300) }))
    .filter(item => !isUsed(words.find(entry => entry.id === item.entryId)!))
  // 之前说明过不适合的，这次没有提到也保留。
  for (const item of plan.story?.skipped ?? []) {
    const entry = words.find(row => row.id === item.entryId)
    if (entry && !isUsed(entry) && !skipped.some(row => row.entryId === item.entryId)) skipped.push(item)
  }
  const handled = words.filter(entry => isUsed(entry) || skipped.some(item => item.entryId === entry.id))
  const time = now.toISOString()
  const story = {
    id: plan.story?.id ?? crypto.randomUUID(),
    sceneId,
    title: (data.title.trim() || plan.story?.title || '场景文章').slice(0, 100),
    genre: (data.genre.trim() || plan.story?.genre || '').slice(0, 40),
    body,
    translation: data.translation.trim().slice(0, 10000),
    entryIds: handled.map(entry => entry.id),
    uses: uses.filter(use => handled.some(entry => entry.id === use.entryId)),
    skipped,
    createdAt: plan.story?.createdAt ?? time,
    updatedAt: time,
  }
  return storySchema.parse(story)
}

/** 保存文章，并记下保存前的版本，可以撤销。 */
export async function saveStory(story: Story, database: KotobaDB = db) {
  await database.transaction('rw', [database.stories, database.settings], async () => {
    const before = (await database.stories.get(story.id)) ?? null
    await database.stories.put(story)
    await database.settings.put({ id: 'story-undo', value: { storyId: story.id, before } })
  })
}

export async function undoStory(database: KotobaDB = db) {
  return database.transaction('rw', [database.stories, database.settings], async () => {
    const row = await database.settings.get('story-undo')
    if (!row) return false
    const { storyId, before } = row.value as { storyId: string; before: Story | null }
    // 更新时间改为现在，同步时以撤销后的为准。
    if (before) await database.stories.put({ ...before, updatedAt: new Date().toISOString() })
    else await database.stories.delete(storyId)
    await database.settings.delete('story-undo')
    return true
  })
}

export async function deleteStory(id: string, database: KotobaDB = db) {
  await database.transaction('rw', [database.stories, database.settings], async () => {
    const before = await database.stories.get(id)
    if (!before) return
    await database.stories.delete(id)
    await database.settings.put({ id: 'story-undo', value: { storyId: id, before } })
  })
}

/** 把正文切成片段，标出用上的表达，用来高亮并链接到词条。 */
export function highlight(body: string, used: Map<string, string>): Part[] {
  const marks = [...used.entries()].filter(([, form]) => form).sort((a, b) => b[1].length - a[1].length)
  let parts: Part[] = [{ text: body }]
  for (const [entryId, form] of marks) {
    parts = parts.flatMap(part => {
      if (part.entryId || !part.text.includes(form)) return [part]
      const pieces = part.text.split(form)
      return pieces.flatMap((piece, index) => [
        ...(piece ? [{ text: piece }] : []),
        ...(index < pieces.length - 1 ? [{ text: form, entryId }] : []),
      ])
    })
  }
  return parts
}
