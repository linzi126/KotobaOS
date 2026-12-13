import { db } from './db'
import { listTags } from './tags'
import type { Tag } from './taxonomy'

const scenarios: Record<string, string> = {
  'scene:restaurant': '在餐厅点餐、确认配料或结账时组织一句话。',
  'scene:meeting': '在会议中用一句话确认信息、提出问题或说明自己的意见。',
  'scene:mail': '写一句适合工作邮件的表述，注意对方和语气。',
  'scene:incident': '向同事说明故障现象、影响或当前处理进度。',
  'scene:work': '在工作中用一句话说明进展、约定或需要确认的事项。',
  'scene:medical': '向医护人员描述症状、确认用药或复诊安排。',
  'scene:government': '在行政窗口说明办理目的或确认需要的资料。',
  'scene:transport': '确认换乘、票价或发车时间。',
  'scene:family': '在家庭对话中说明一个安排或自己的想法。',
  'scene:daily': '回想一个今天可能遇到的日常场景，写出你会说的话。',
}

export async function usageTasks(itemId: string, database = db) {
  const [item, tags, links] = await Promise.all([
    database.knowledge.get(itemId), listTags(database),
    database.table('knowledgeTags').where('itemId').equals(itemId).toArray(),
  ])
  if (!item) return []
  const tagsById = new Map(tags.map(tag => [tag.id, tag]))
  const assigned = new Set(links.map(link => link.tagId))
  const selected = tags.filter(tag => tag.dimension === 'scene' && assigned.has(tag.id))
  const parents = new Set(selected.map(tag => tag.parentId))
  const tasks = selected.filter(tag => !parents.has(tag.id)).map(tag => ({
    id: tag.id,
    scene: tag.label,
    prompt: taskPrompt(tag, tagsById),
    expression: item.expression,
  }))
  if (!tasks.length) tasks.push({ id: 'daily', scene: '日常生活', prompt: scenarios['scene:daily'], expression: item.expression })
  return tasks
}

function taskPrompt(tag: Tag, tags: Map<string, Tag>) {
  const seen = new Set<string>()
  for (let node: Tag | undefined = tag; node && !seen.has(node.id); node = node.parentId ? tags.get(node.parentId) : undefined) {
    if (scenarios[node.id]) return scenarios[node.id]
    seen.add(node.id)
  }
  return '在「' + tag.label + '」场景里，用一句日语完成一个真实的沟通目标。'
}
