import Papa from 'papaparse'
import { db } from './db'
import { createStudyCards } from './study-card'
import { preparationId } from './inbox-draft'
import { suggestTags, taxonomy, type Tag } from './taxonomy'
export { taxonomy, type Tag } from './taxonomy'
import { kind, knowledgeSchema, type KnowledgeItem } from './model'

export const kinds: Record<KnowledgeItem['kind'], string> = {
  word: '词汇', phrase: '短语', grammar: '语法', idiom: '惯用语',
  collocation: '固定搭配', honorific: '敬语', expression: '自然表达', context: '完整语境',
}

type Meaning = { zh: string; ja: string; qualifier: string; en?: string; dictionaryId?: string }
type Example = { ja: string; zh: string }
export type Candidate = {
  inboxId: string; expression: string; kind: KnowledgeItem['kind']; kana: string | null
  meanings: Meaning[]; tags: string[]; examples: Example[]; collocations?: string[]
  synonyms?: string[]; usage?: string; tagConfidence?: Record<string, number>
}

const grammar = /^[～〜~]|(?:にほかならない|ざるを得ない|と相まって|にかかわらず|を余儀なくされる)$/u
const honorific = /^(?:お世話になっております|恐れ入ります|かしこまりました|承知いたしました|申し上げ)/u
const kanaPattern = /^[\p{Script=Hiragana}\p{Script=Katakana}ー・\s]+$/u

export function normalized(value: string) {
  return value.normalize('NFKC').trim().toLowerCase().replace(/[ァ-ヶ]/g, letter => String.fromCharCode(letter.charCodeAt(0) - 96))
}

export function draft(raw: string, inboxId: string, source: string): Candidate {
  const expression = raw.trim().normalize('NFC')
  const type = grammar.test(expression) ? 'grammar' : honorific.test(expression) ? 'honorific'
    : /[。！？]/u.test(expression) ? 'context' : /[\s、]/u.test(expression) ? 'phrase' : 'word'
  const tagConfidence = suggestTags(expression, source, type)
  return { inboxId, expression, kind: type, kana: kanaPattern.test(expression) ? normalized(expression) : null,
    meanings: [], tags: Object.keys(tagConfidence), examples: [], tagConfidence }
}

function sameSense(one: Meaning, other: Meaning) {
  return Boolean((one.dictionaryId && one.dictionaryId === other.dictionaryId && one.en && one.en === other.en)
    || (normalized(one.zh) && normalized(one.zh) === normalized(other.zh))
    || (normalized(one.ja) && normalized(one.ja) === normalized(other.ja)))
}

async function mergeEvidence(item: KnowledgeItem, candidate: Candidate, database: typeof db) {
  if (item.kind !== candidate.kind) return false
  const kana = normalized(candidate.kana || '')
  const existingKana = normalized(item.kana)
  if (kana && existingKana && kana !== existingKana) return false
  if (normalized(candidate.expression) === normalized(item.expression)) return true
  if (!kana || kana !== existingKana) return false
  const meanings = await database.table<Meaning>('meanings').where('itemId').equals(item.id).toArray()
  return candidate.meanings.some(meaning => meanings.some(other => sameSense(meaning, other)))
}

export async function matchKnowledge(candidate: Candidate, database = db) {
  const expression = candidate.expression.trim().normalize('NFC')
  const kana = normalized(candidate.kana || '')
  const indexed = await Promise.all([
    database.knowledge.where('expression').anyOf([...new Set([expression, normalized(expression)])]).limit(40).toArray(),
    kana ? database.knowledge.where('kana').anyOf([...new Set([candidate.kana!.trim(), kana])]).limit(40).toArray() : [],
    kana ? database.table<{ itemId: string }>('readings').where('kana').equals(kana).limit(40).toArray() : [],
  ])
  const alternatives = await database.knowledge.bulkGet(indexed[2].map(reading => reading.itemId))
  const records = new Map([...indexed[0], ...indexed[1], ...alternatives].filter(item => item !== undefined).map(item => [item.id, item]))
  return Promise.all([...records.values()].map(async item => ({
    item, mergeable: await mergeEvidence(item, candidate, database),
  })))
}

type RawEntry = { raw: string; source: string }

export async function parseRawFile(file: Pick<File, 'name' | 'text'>): Promise<RawEntry[]> {
  const raw = (await file.text()).replace(/^\uFEFF/, '')
  let entries: RawEntry[]
  if (/\.txt$/i.test(file.name)) {
    entries = raw.split(/\r?\n/).filter(line => line.trim()).map(line => ({ raw: line, source: file.name }))
  } else if (/\.csv$/i.test(file.name)) {
    const parsed = Papa.parse<Record<string, string>>(raw, { header: true, skipEmptyLines: 'greedy' })
    if (parsed.errors.length || !parsed.meta.fields?.includes('raw')) throw new Error('CSV 须包含 raw 列，可选 source 列。')
    entries = parsed.data.map(row => ({ raw: row.raw, source: row.source || file.name }))
  } else if (/\.json$/i.test(file.name)) {
    const value: unknown = JSON.parse(raw)
    if (!Array.isArray(value)) throw new Error('原文 JSON 须为字符串或 { "raw": "...", "source": "..." } 的数组。')
    entries = value.map(row => {
      if (typeof row === 'string') return { raw: row, source: file.name }
      if (!row || typeof row.raw !== 'string' || (row.source !== undefined && typeof row.source !== 'string')) throw new Error('存在无效的原文记录。')
      return { raw: row.raw, source: row.source ?? file.name }
    })
  } else throw new Error('请选择 TXT、CSV 或 JSON 文件。')
  if (!entries.length || entries.some(entry => typeof entry.raw !== 'string' || !entry.raw.trim())) throw new Error('文件没有有效原文，或存在空白记录。')
  return entries
}

export async function importRawFile(name: string, entries: RawEntry[], database = db, onProgress?: (written: number) => void) {
  if (!entries.length || entries.some(entry => !entry.raw.trim())) throw new Error('没有有效原文。')
  const now = new Date().toISOString()
  // Atomic import, with one audit record for the batch.
  await database.transaction('rw', [database.inbox, database.table('imports')], async () => {
    const batchSize = 500
    for (let offset = 0; offset < entries.length; offset += batchSize) {
      const chunk = entries.slice(offset, offset + batchSize)
      await database.inbox.bulkAdd(chunk.map(entry => ({
        ...entry, id: crypto.randomUUID(), status: 'pending', createdAt: now, updatedAt: now,
      })))
      onProgress?.(offset + chunk.length)
    }
    await database.table('imports').add({ id: crypto.randomUUID(), createdAt: now, name, count: entries.length })
  })
  return entries.length
}

type Selection = { candidate: Candidate; mergeId?: string }

export async function confirmCandidates(inboxId: string, selections: Selection[], provenance: 'manual' | 'local' | 'ai', database = db) {
  if (!selections.length) throw new Error('请选择至少一条候选。')
  const names = ['inbox', 'knowledge', 'meanings', 'readings', 'examples', 'tags', 'knowledgeTags', 'encounters', 'cards', 'sessions']
  return database.transaction('rw', names, async () => {
    const entry = await database.inbox.get(inboxId)
    if (!entry || entry.status === 'filed') throw new Error('该条原文不存在或已入库，请刷新后重试。')
    const now = new Date().toISOString()
    const tagTable = database.table<Tag>('tags')
    const tags = await tagTable.toArray()
    const byLabel = new Map<string, Tag>()
    for (const tag of [...taxonomy, ...tags]) {
      for (const label of [tag.label, ...tag.aliases]) byLabel.set(normalized(label), tag)
    }

    async function ensureTag(tag: Tag) {
      if (await tagTable.get(tag.id)) return
      if (tag.parentId && !await tagTable.get(tag.parentId)) {
        const parent = taxonomy.find(item => item.id === tag.parentId)
        if (parent) await ensureTag(parent)
      }
      await tagTable.add(tag)
    }

    const savedIds: string[] = []
    for (const { candidate, mergeId } of selections) {
      const expression = candidate.expression.trim().normalize('NFC')
      const kana = candidate.kana?.trim() || ''
      const type = kind.parse(candidate.kind)
      if (!expression || candidate.inboxId !== entry.id) throw new Error('候选原文关联不符或表达为空。')
      let itemId: string = crypto.randomUUID()
      const existing = mergeId ? await database.knowledge.get(mergeId) : undefined
      if (mergeId) {
        if (!existing || !await mergeEvidence(existing, candidate, database)) {
          throw new Error('同一知识点须具有相同表达及相容读音；不同表记也须有一致的读音和词义证据。')
        }
        itemId = existing.id
        await database.knowledge.update(itemId, { encounters: existing.encounters + 1, updatedAt: now })
      } else {
        await database.knowledge.add(knowledgeSchema.parse({
          id: itemId, kind: type, expression, original: entry.raw, kana,
          ruby: kana ? [{ text: expression, reading: kana }] : [],
          zh: candidate.meanings.find(meaning => meaning.zh)?.zh || '', ja: candidate.meanings.find(meaning => meaning.ja)?.ja || '', en: candidate.meanings.find(meaning => meaning.en)?.en, partOfSpeech: '',
          collocations: candidate.collocations || [], synonyms: candidate.synonyms || [], antonyms: [],
          restrictions: candidate.usage ? [candidate.usage] : [], scenes: [], register: '',
          source: entry.source, context: entry.raw, notes: '', favorite: false, stage: 0,
          encounters: 1, provenance, confirmed: true, createdAt: now, updatedAt: now,
        }))
        await database.table('cards').bulkAdd(createStudyCards({ id: itemId, kind: type }, new Date(now)))
      }
      const record = { id: crypto.randomUUID(), itemId, source: entry.source, context: entry.raw, createdAt: now }
      await database.table('encounters').add(record)
      if (kana) {
        const readings = database.table('readings')
        if (!await readings.where('itemId').equals(itemId).filter(row => normalized(row.kana) === normalized(kana)).first()) {
          await readings.add({ id: crypto.randomUUID(), itemId, kana, confirmed: provenance === 'manual' || provenance === 'ai' })
        }
      }
      const meanings = database.table('meanings')
      for (const meaning of candidate.meanings.filter(value => value.zh || value.ja || value.en)) {
        if (!await meanings.where('itemId').equals(itemId).filter(row => row.zh === meaning.zh && row.ja === meaning.ja && row.qualifier === meaning.qualifier && row.en === meaning.en && row.dictionaryId === meaning.dictionaryId).first()) {
          await meanings.add({ ...meaning, id: crypto.randomUUID(), itemId })
        }
      }
      const examples = database.table('examples')
      for (const example of candidate.examples) {
        if (!await examples.where('itemId').equals(itemId).filter(row => row.ja === example.ja && row.zh === example.zh).first()) {
          await examples.add({ ...example, id: crypto.randomUUID(), itemId, source: entry.source })
        }
      }
      for (const label of candidate.tags) {
        const tag = byLabel.get(normalized(label))
        if (!tag) continue
        await ensureTag(tag)
        const links = database.table('knowledgeTags')
        if (!await links.where('[itemId+tagId]').equals([itemId, tag.id]).filter(row => row.meaningId === null).first()) {
          await links.add({ id: crypto.randomUUID(), itemId, tagId: tag.id, meaningId: null, confirmed: true, confidence: provenance === 'local' ? candidate.tagConfidence?.[label] ?? null : null })
        }
      }
      savedIds.push(itemId)
    }
    await database.inbox.update(inboxId, { status: 'filed', updatedAt: now })
    await database.table('sessions').delete(preparationId(inboxId))
    return savedIds
  })
}
