import Papa from 'papaparse'
import { db } from './db'
import { createStudyCards } from './study-card'
import { preparationId } from './inbox-draft'
import { kind, knowledgeSchema, type KnowledgeItem } from './model'

export const kinds: Record<KnowledgeItem['kind'], string> = {
  word: '词汇', phrase: '短语', grammar: '语法', idiom: '惯用语',
  collocation: '固定搭配', honorific: '敬语', expression: '自然表达', context: '完整语境',
}

export type Tag = { id: string; dimension: string; label: string; parentId: string | null; aliases: string[] }

export const taxonomy: Tag[] = [
  { id: 'scene:daily', dimension: 'scene', label: '日常生活', parentId: null, aliases: [] },
  { id: 'scene:restaurant', dimension: 'scene', label: '餐厅', parentId: 'scene:daily', aliases: ['居酒屋'] },
  { id: 'scene:work', dimension: 'scene', label: '职场办公', parentId: null, aliases: ['职场', '工作'] },
  { id: 'scene:meeting', dimension: 'scene', label: '商务会议', parentId: 'scene:work', aliases: ['会议'] },
  { id: 'scene:mail', dimension: 'scene', label: '商务邮件', parentId: 'scene:work', aliases: ['邮件'] },
  { id: 'scene:medical', dimension: 'scene', label: '医院', parentId: 'scene:daily', aliases: ['就医'] },
  { id: 'domain:it', dimension: 'domain', label: 'IT', parentId: null, aliases: ['信息技术'] },
  { id: 'domain:ops', dimension: 'domain', label: '系统运维', parentId: 'domain:it', aliases: ['运维'] },
  { id: 'domain:food', dimension: 'domain', label: '美食', parentId: null, aliases: [] },
  { id: 'register:polite', dimension: 'register', label: '敬语', parentId: null, aliases: ['礼貌表达'] },
  { id: 'structure:grammar', dimension: 'structure', label: '语法', parentId: null, aliases: [] },
]

type Meaning = { zh: string; ja: string; qualifier: string; en?: string; dictionaryId?: string }
type Example = { ja: string; zh: string }
export type Candidate = {
  inboxId: string; expression: string; kind: KnowledgeItem['kind']; kana: string | null
  meanings: Meaning[]; tags: string[]; examples: Example[]; collocations?: string[]
  synonyms?: string[]; usage?: string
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
  const signals = expression + ' ' + source
  const tags = new Set<string>()
  if (/切り戻|障害対応|デプロイ|サーバ|運维/u.test(signals)) {
    tags.add('IT'); tags.add('系统运维'); tags.add('职场办公')
  }
  if (/お通し|居酒屋|ご注文|お会計|餐厅/u.test(signals)) {
    tags.add('日常生活'); tags.add('餐厅'); tags.add('美食')
  }
  if (/会議|会议/u.test(signals)) { tags.add('职场办公'); tags.add('商务会议') }
  if (/メール|邮件/u.test(signals)) { tags.add('职场办公'); tags.add('商务邮件') }
  if (/病院|診察|就医/u.test(signals)) { tags.add('日常生活'); tags.add('医院') }
  if (type === 'grammar') tags.add('语法')
  if (type === 'honorific') tags.add('敬语')
  return { inboxId, expression, kind: type, kana: kanaPattern.test(expression) ? normalized(expression) : null, meanings: [], tags: [...tags], examples: [] }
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

export async function importRawFile(name: string, entries: RawEntry[], database = db) {
  if (!entries.length || entries.some(entry => !entry.raw.trim())) throw new Error('没有有效原文。')
  const now = new Date().toISOString()
  // Atomic import, with one audit record for the batch.
  await database.transaction('rw', [database.inbox, database.table('imports')], async () => {
    await database.inbox.bulkAdd(entries.map(entry => ({
      ...entry, id: crypto.randomUUID(), status: 'pending', createdAt: now, updatedAt: now,
    })))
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
        if (!existing || normalized(existing.expression) !== normalized(expression) || existing.kind !== type ||
          (kana && existing.kana && normalized(kana) !== normalized(existing.kana))) {
          throw new Error('同一知识点须具有相同表达、类型和相容读音。')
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
          await links.add({ id: crypto.randomUUID(), itemId, tagId: tag.id, meaningId: null, confirmed: true, confidence: null })
        }
      }
      savedIds.push(itemId)
    }
    await database.inbox.update(inboxId, { status: 'filed', updatedAt: now })
    await database.table('sessions').delete(preparationId(inboxId))
    return savedIds
  })
}
