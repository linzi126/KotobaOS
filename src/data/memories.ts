import { guessScenes } from './auto-scene'
import { noteLines } from './chat-ai'
import { defaultScenes, sceneIdFor } from './legacy'
import { samples, situations, notices } from './samples'
import { coverage, findForm, highlight } from './stories'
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

// 额外发现的词只匹配原文。避开单个假名、汉字复合词里的单字和纯假名词尾。
function occurs(body: string, text: string) {
  if (!text || !body.includes(text)) return false
  if ([...text].length === 1 && !/\p{Script=Han}/u.test(text)) return false
  if (/^\p{Script=Han}$/u.test(text)) {
    return body.split(text).some((piece, index, pieces) => index > 0 &&
      !/\p{Script=Han}$/u.test(pieces[index - 1]) && !/^\p{Script=Han}/u.test(piece))
  }
  if (/^[ぁ-ん]{2}$/u.test(text)) return body.split(text).some((piece, index, pieces) =>
    index > 0 && !/[ぁ-ん]$/u.test(pieces[index - 1]) && !/^[ぁ-ん]/u.test(piece))
  return true
}

// 按当前场景重新建双向索引，不写入词条。改词、移出场景、撤销或同步后自动重算。
export function readingGraph(scene: Scene, entries: Entry[], stories: Story[]) {
  const words = entries.filter(entry => entry.sceneIds.includes(scene.id))
  const byId = new Map(words.map(entry => [entry.id, entry]))
  const byWord = new Map<string, Memory[]>()
  const memories: Memory[] = []
  function add(id: string, title: string, genre: string, source: string, body: string, translation: string, links?: Map<string, string>) {
    // 已保存的文章只按明确关联的 ID 判断，防止多义词或碰巧同形的字串跨词条串联。
    const forms = links ?? new Map(words.filter(word => occurs(body, word.text)).map(word => [word.id, word.text]))
    if (!forms.size) return
    const ja = paragraphs(body)
    const zh = paragraphs(translation)
    const paired = ja.length === zh.length
    const memory: Memory = {
      id, title, genre, source, words: [...forms.keys()].map(key => byId.get(key)!),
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
  for (const story of stories.filter(row => row.sceneId === scene.id).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))) {
    const own = story.genre.startsWith('自写 · ')
    add(story.id, story.title, own ? story.genre.slice(5) : story.genre || '短文', own ? '我的原文' : 'AI 辅助',
      story.body, story.translation, coverage(story, byId).used)
  }
  // 用户原句只在所属场景明确时使用。通用例句还要命中场景线索，不拿词典兜底。
  const defaults = new Set(defaultScenes.map(item => sceneIdFor(item.tag)))
  const originals = new Map<string, { source: string; zh: string; links: Map<string, string> }>()
  for (const word of words) {
    if (word.sceneIds.length !== 1) continue
    const sentences = word.kind === 'sentence'
      ? [{ ja: word.text, zh: word.meaning, source: '收录的句子' }]
      : [...noteLines(word.note, '场景句').map(line => ({ ...line, source: '收录时的场景句' })),
        { ja: word.example, zh: word.exampleMeaning, source: '词条原句' }]
    for (const { ja, zh, source } of sentences) {
      if (!ja.trim() || (word.kind !== 'sentence' && ja.trim() === word.text)) continue
      const form = findForm(ja, word)
      if (!form) continue
      const hints = guessScenes(ja, defaults)
      if ((source === '词条原句' || hints.length) && !hints.includes(scene.id)) continue
      const row = originals.get(ja) ?? { source, zh, links: new Map<string, string>() }
      row.links.set(word.id, form)
      originals.set(ja, row)
    }
  }
  for (const [ja, row] of originals) {
    add('original:' + ja, scene.name + ' · ' + [...row.links.values()].join('、'), '用法', row.source, ja, row.zh, row.links)
  }
  // 默认场景被改作其他用途后，不再用原场景的示例。
  const tag = defaultScenes.find(item => item.name === scene.name && sceneIdFor(item.tag) === scene.id)?.tag
  for (const item of [...notices, ...situations, ...samples]) {
    if ('scene:' + item.scene !== tag) continue
    add('sample:' + item.title, item.title, item.kind, '内置', item.lines.map(line => line[0]).join('\n'), item.lines.map(line => line[1]).join('\n'))
  }
  return { memories, byWord, missing: words.filter(word => !byWord.has(word.id)) }
}

export type ReadingGraph = ReturnType<typeof readingGraph>
