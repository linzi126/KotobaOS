import { db } from './db'
import { normalized, taxonomy, type Tag } from './organize'

export async function listTags(database = db) {
  const rows = await database.table<Tag>('tags').toArray()
  return [...new Map([...taxonomy, ...rows].map(tag => [tag.id, tag])).values()]
}

async function ensureTag(tag: Tag, tags: Tag[], database: typeof db) {
  const table = database.table<Tag>('tags')
  if (await table.get(tag.id)) return
  const parent = tags.find(row => row.id === tag.parentId)
  if (parent) await ensureTag(parent, tags, database)
  await table.add(tag)
}

export async function saveCustomTag(input: { id?: string; label: string; dimension: string; parentId: string | null }, database = db) {
  return database.transaction('rw', ['tags'], async () => {
    const tags = await listTags(database)
    const existing = input.id && tags.find(tag => tag.id === input.id)
    const label = input.label.trim()
    if (!label || label.length > 80 || !['scene', 'domain', 'register', 'structure', 'priority', 'source'].includes(input.dimension)) {
      throw new Error('请输入 1 到 80 字的有效标签。')
    }
    if (input.id && (!existing || !existing.id.startsWith('custom:') || existing.dimension !== input.dimension)) {
      throw new Error('只能修改自定义标签，维度需保持一致。')
    }
    if (tags.some(tag => tag.id !== input.id && [tag.label, ...tag.aliases].some(value => normalized(value) === normalized(label)))) {
      throw new Error('标签名称或同义名称已存在。')
    }
    const parent = tags.find(tag => tag.id === input.parentId)
    if (input.parentId && (!parent || parent.dimension !== input.dimension)) throw new Error('父标签必须属于同一维度。')
    const visited = new Set<string>()
    for (let node = parent; node; node = tags.find(row => row.id === node?.parentId)) {
      if (node.id === input.id || visited.has(node.id)) throw new Error('父标签不能形成循环。')
      visited.add(node.id)
    }
    if (parent) await ensureTag(parent, tags, database)
    const id = input.id || 'custom:' + crypto.randomUUID()
    await database.table<Tag>('tags').put({ id, label, dimension: input.dimension, parentId: input.parentId, aliases: existing ? existing.aliases : [] })
    return id
  })
}

export async function assignTag(itemId: string, tagId: string, meaningId: string | null, attach: boolean, database = db) {
  return database.transaction('rw', ['tags', 'knowledgeTags', 'knowledge', 'meanings'], async () => {
    const tags = await listTags(database)
    const tag = tags.find(row => row.id === tagId)
    const meaning = meaningId ? await database.table('meanings').get(meaningId) : undefined
    if (!tag || !await database.knowledge.get(itemId) || (meaningId && meaning?.itemId !== itemId)) {
      throw new Error('该知识点、词义或标签已更新。')
    }
    const links = database.table('knowledgeTags')
    const matching = links.where('[itemId+tagId]').equals([itemId, tagId]).filter(row => row.meaningId === meaningId)
    if (!attach) {
      await matching.delete()
      return
    }
    await ensureTag(tag, tags, database)
    const existing = await matching.first()
    if (existing) await links.update(existing.id, { confirmed: true })
    else await links.add({ id: crypto.randomUUID(), itemId, tagId, meaningId, confirmed: true, confidence: null })
  })
}

export async function editSelectedKnowledge(itemIds: string[], changes: { tagId?: string; removeTagId?: string; favorite?: boolean }, database = db) {
  const ids = [...new Set(itemIds)]
  const { tagId, removeTagId, favorite } = changes
  if (!ids.length || (!tagId && !removeTagId && favorite === undefined)) return 0
  if (tagId && tagId === removeTagId) throw new Error('添加与移除需要选择不同标签。')
  return database.transaction('rw', ['knowledge', 'tags', 'knowledgeTags'], async () => {
    const items = await database.knowledge.bulkGet(ids)
    if (items.some(item => !item)) throw new Error('部分知识点已不存在，未保存任何更改。')
    if (tagId || removeTagId) {
      const tags = await listTags(database)
      const addedTag = tags.find(row => row.id === tagId)
      if ((tagId && !addedTag) || (removeTagId && !tags.some(row => row.id === removeTagId))) {
        throw new Error('标签已不存在，未保存任何更改。')
      }
      const links = database.table('knowledgeTags')
      const knowledgeLinks = (id: string) => links.where('[itemId+tagId]').anyOf(ids.map(itemId => [itemId, id]))
        .filter(link => link.meaningId === null)
      if (removeTagId) await knowledgeLinks(removeTagId).delete()
      if (addedTag) {
        await ensureTag(addedTag, tags, database)
        const existing = await knowledgeLinks(addedTag.id).toArray()
        const present = new Set(existing.map(link => link.itemId))
        await links.bulkAdd(ids.filter(id => !present.has(id)).map(itemId => ({
          id: crypto.randomUUID(), itemId, tagId: addedTag.id, meaningId: null, confirmed: true, confidence: null,
        })))
      }
    }
    if (favorite !== undefined) {
      await database.knowledge.where('id').anyOf(ids).modify({ favorite })
    }
    return ids.length
  })
}

export async function mergeCustomTag(sourceId: string, targetId: string, database = db) {
  return database.transaction('rw', ['tags', 'knowledgeTags'], async () => {
    const tags = await listTags(database)
    const source = tags.find(tag => tag.id === sourceId)
    const target = tags.find(tag => tag.id === targetId)
    if (!source?.id.startsWith('custom:') || !target || source.dimension !== target.dimension || source.id === target.id) {
      throw new Error('请选择两个不同的同维度标签，从自定义标签合并。')
    }
    const visited = new Set<string>()
    for (let node: Tag | undefined = target; node; node = tags.find(row => row.id === node?.parentId)) {
      if (node.id === source.id || visited.has(node.id)) throw new Error('不能合并到该标签的下级。')
      visited.add(node.id)
    }
    await ensureTag(target, tags, database)
    const table = database.table<Tag>('tags')
    await table.put({ ...target, aliases: [...new Set([...target.aliases, source.label, ...source.aliases])] })
    await table.where('parentId').equals(source.id).modify({ parentId: target.id })
    const links = database.table('knowledgeTags')
    for (const row of await links.where('tagId').equals(source.id).toArray()) {
      const existing = await links.where('[itemId+tagId]').equals([row.itemId, target.id]).filter(link => link.meaningId === row.meaningId).first()
      if (existing) {
        const confidence = Math.max(existing.confidence ?? -1, row.confidence ?? -1)
        await links.update(existing.id, { confirmed: existing.confirmed || row.confirmed, confidence: confidence < 0 ? null : confidence })
        await links.delete(row.id)
      } else {
        await links.update(row.id, { tagId: target.id })
      }
    }
    await table.delete(source.id)
  })
}

export function tagScope(id: string, tags: Tag[]) {
  const root = tags.find(tag => tag.id === id)
  const scope = new Set([id])
  if (!root) return [...scope]
  const children = new Map<string, string[]>()
  for (const tag of tags) {
    if (!tag.parentId || tag.dimension !== root.dimension) continue
    const siblings = children.get(tag.parentId) || []
    siblings.push(tag.id)
    children.set(tag.parentId, siblings)
  }
  for (const parent of scope) {
    for (const child of children.get(parent) || []) scope.add(child)
  }
  return [...scope]
}

export async function itemsWithTags(ids: string[], database = db) {
  const matches = new Set<string>()
  await database.table('knowledgeTags').where('tagId').anyOf(ids).each(link => { matches.add(link.itemId) })
  return matches
}
