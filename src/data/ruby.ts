import { ref, watch } from 'vue'
import { db } from './db'
import { normalized } from './organize'
import { rubyPart, type KnowledgeItem, type RubyPart } from './model'

export type RubyMode = 'full' | 'smart' | 'test' | 'immersion'
const modes: RubyMode[] = ['full', 'smart', 'test', 'immersion']
const key = 'kotoba-ruby-mode'
function initialMode(): RubyMode {
  try { return modes.find(mode => mode === localStorage.getItem(key)) || 'smart' }
  catch { return 'smart' }
}
export const rubyMode = ref<RubyMode>(initialMode())
watch(rubyMode, value => {
  try { localStorage.setItem(key, value) } catch { /* This session still uses the selected mode. */ }
})

export function rubyFor(item: KnowledgeItem, text: string) {
  if (text === item.expression) return item.ruby
  return item.annotations?.find(annotation => annotation.text === text)?.parts || []
}

export async function saveRuby(itemId: string, text: string, parts: RubyPart[], database = db) {
  const clean = parts.map(part => rubyPart.parse({ text: part.text, reading: normalized(part.reading) }))
  if (!text || clean.map(part => part.text).join('') !== text) throw new Error('注音分段必须完整保留原文。')
  if (clean.some(part => part.reading && !/^[\p{Script=Hiragana}ー・\s]+$/u.test(part.reading))) {
    throw new Error('读音请使用假名。')
  }
  return database.transaction('rw', ['knowledge', 'readings'], async () => {
    const item = await database.knowledge.get(itemId)
    if (!item) throw new Error('知识点已更新，请重新打开。')
    const updatedAt = new Date().toISOString()
    if (text === item.expression) {
      const kana = normalized(clean.map(part => part.reading || part.text).join('')).replace(/[\s\p{P}~〜～]/gu, '')
      if (!/^[\p{Script=Hiragana}ー]+$/u.test(kana)) throw new Error('词条的所有汉字都需要读音。')
      await database.knowledge.update(itemId, { kana, ruby: clean, updatedAt })
      const readings = database.table('readings')
      const existing = await readings.where('itemId').equals(itemId).filter(row => normalized(row.kana) === kana).first()
      if (existing) await readings.update(existing.id, { confirmed: true })
      else await readings.add({ id: crypto.randomUUID(), itemId, kana, confirmed: true })
    } else {
      const annotations = (item.annotations || []).filter(annotation => annotation.text !== text)
      if (clean.some(part => part.reading)) annotations.push({ text, parts: clean })
      await database.knowledge.update(itemId, { annotations, updatedAt })
    }
    return (await database.knowledge.get(itemId))!
  })
}
