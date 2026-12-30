import { coverage, highlight, isManagedStory } from './stories'
import type { Entry, Scene, Story } from './schema'

export type Memory = {
  id: string
  title: string
  genre: string
  source: string
  words: Entry[]
  lines: { ja: string; zh: string; parts: ReturnType<typeof highlight> }[]
  translation: string
}

const paragraphs = (value: string) => value.split('\n').map(line => line.trim()).filter(Boolean)

// 按当前场景重新建双向索引，不写入词条。改词、移出场景、撤销或同步后自动重算。
export function readingGraph(scene: Scene, entries: Entry[], stories: Story[]) {
  const words = entries.filter(entry => entry.sceneIds.includes(scene.id))
  const byId = new Map(words.map(entry => [entry.id, entry]))
  const byWord = new Map<string, Memory[]>()
  const memories: Memory[] = []
  const managed = stories.filter(row => row.sceneId === scene.id && isManagedStory(row))
  for (const story of managed.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))) {
    const forms = coverage(story, byId).used
    if (!forms.size) continue
    const { id, title, genre, body, translation } = story
    const ja = paragraphs(body)
    const zh = paragraphs(translation)
    const paired = ja.length === zh.length
    const memory: Memory = {
      id, title, genre: genre || '短文', source: 'AI 读物', words: [...forms.keys()].map(key => byId.get(key)!),
      lines: ja.map((text, i) => ({ ja: text, zh: paired ? zh[i] : '', parts: highlight(text, forms) })),
      translation: paired ? '' : translation,
    }
    memories.push(memory)
    for (const word of memory.words) {
      const links = byWord.get(word.id) ?? []
      links.push(memory)
      byWord.set(word.id, links)
    }
  }
  return { memories, byWord, missing: words.filter(word => !byWord.has(word.id)) }
}

export type ReadingGraph = ReturnType<typeof readingGraph>
