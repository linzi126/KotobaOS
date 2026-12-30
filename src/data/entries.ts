import { db } from './db'
import { entrySchema, type Entry, type EntryKind } from './schema'
import { searchEntries } from './search'
import { normalized } from './search-keys'
import { mastery, newCard, type Mastery } from './srs'

export type EntryInput = Pick<Entry, 'text' | 'reading' | 'meaning' | 'example' | 'exampleMeaning' | 'note' | 'source' | 'sceneIds'>
  & { kind?: EntryKind; starred?: boolean }

/** 收录表单的内容。 */
export type FormValue = Required<Pick<EntryInput, 'kind'>> & Omit<EntryInput, 'kind' | 'starred'>

export function emptyForm(sceneIds: string[] = [], source = ''): FormValue {
  return { kind: 'word', text: '', reading: '', meaning: '', example: '', exampleMeaning: '', note: '', source, sceneIds }
}

export function cleanText(value: string) {
  return value.normalize('NFC').replace(/\s+/gu, ' ').trim()
}

export function sameText(a: string, b: string) {
  return normalized(cleanText(a)) === normalized(cleanText(b))
}

/** 粗略判断类型，保存前可以手动改。 */
export function guessKind(text: string): EntryKind {
  const value = cleanText(text)
  if (/[。！？!?]/u.test(value) || [...value].length >= 18) return 'sentence'
  if (/[\s、，,]/u.test(value) || [...value].length >= 8) return 'phrase'
  return 'word'
}

function build(input: EntryInput, now: Date, current?: Entry): Entry {
  const timestamp = now.toISOString()
  const card = current?.card ?? newCard(now)
  return entrySchema.parse({
    id: current?.id ?? crypto.randomUUID(),
    kind: input.kind ?? current?.kind ?? guessKind(input.text),
    text: cleanText(input.text),
    reading: input.reading.trim(),
    meaning: input.meaning.trim(),
    example: input.example.trim(),
    exampleMeaning: input.exampleMeaning.trim(),
    note: input.note.trim(),
    source: input.source.trim(),
    sceneIds: [...new Set(input.sceneIds)],
    starred: input.starred ?? current?.starred ?? false,
    card,
    due: card.due,
    createdAt: current?.createdAt ?? timestamp,
    updatedAt: timestamp,
  })
}

export async function findSame(text: string, database = db) {
  const value = cleanText(text)
  if (!value) return []
  const candidates = await database.entries.where('text').anyOf([...new Set([value, normalized(value)])]).toArray()
  if (candidates.length) return candidates
  // 平假名与片假名写法不同时仍视为同一表达。
  const key = normalized(value)
  return database.entries.filter(entry => normalized(cleanText(entry.text)) === key).limit(5).toArray()
}

export async function addEntry(input: EntryInput, database = db, now = new Date()) {
  const entry = build(input, now)
  await database.entries.add(entry)
  return entry
}

export async function updateEntry(id: string, input: EntryInput, database = db, now = new Date()) {
  return database.transaction('rw', database.entries, async () => {
    const current = await database.entries.get(id)
    if (!current) throw new Error('这条表达已不存在。')
    const entry = build(input, now, current)
    await database.entries.put(entry)
    return entry
  })
}

export async function patchEntry(id: string, changes: Partial<Pick<Entry, 'starred' | 'sceneIds' | 'meaning' | 'reading' | 'example' | 'exampleMeaning' | 'note' | 'kind'>>, database = db) {
  const current = await database.entries.get(id)
  if (!current) throw new Error('这条表达已不存在。')
  const entry = entrySchema.parse({ ...current, ...changes, updatedAt: new Date().toISOString() })
  await database.entries.put(entry)
  return entry
}

/** 删除表达及其复习记录。 */
export async function deleteEntry(id: string, database = db) {
  await database.transaction('rw', [database.entries, database.reviewLog], async () => {
    await database.reviewLog.where('entryId').equals(id).delete()
    await database.entries.delete(id)
  })
}

/** 清空学习进度，下次作为新词出现。复习历史保留。 */
export async function resetProgress(id: string, database = db, now = new Date()) {
  const current = await database.entries.get(id)
  if (!current) return
  const card = newCard(now)
  await database.entries.put({ ...current, card, due: card.due, updatedAt: now.toISOString() })
}

/** 批量粘贴：每行一条，「日语 ｜ 中文」「日语 = 中文」或用 Tab 分隔，中文可省略。 */
export function parseBatch(raw: string) {
  const seen = new Set<string>()
  const items: { text: string; meaning: string }[] = []
  for (const line of raw.split(/\r?\n/u)) {
    const [left, ...rest] = line.split(/\t|｜|\||＝|=/u)
    const text = cleanText(left ?? '')
    if (!text || seen.has(normalized(text))) continue
    seen.add(normalized(text))
    items.push({ text, meaning: cleanText(rest.join(' ')) })
  }
  return items
}

export type CollectionResult = { entry: Entry; previous?: Entry; status: 'added' | 'updated' | 'existing' }

/** 查重和写入共用同一事务，手动、词典、AI 和预览都走这里。 */
export async function collectDrafts(values: FormValue[], database = db, now = new Date()) {
  return database.transaction('rw', database.entries, async () => {
    const results: CollectionResult[] = []
    const seen = new Set<string>()
    for (const value of values) {
      const key = normalized(cleanText(value.text))
      if (seen.has(key)) continue
      seen.add(key)
      const [existing] = await findSame(value.text, database)
      if (!existing) {
        results.push({ entry: await addEntry(value, database, now), status: 'added' })
        continue
      }
      const example = value.example.trim()
      const entry = entrySchema.parse({
        ...existing,
        sceneIds: [...new Set([...existing.sceneIds, ...value.sceneIds])],
        reading: existing.reading || value.reading.trim(),
        meaning: needsMeaning(existing) ? value.meaning.trim() || existing.meaning : existing.meaning,
        example: existing.example || example,
        exampleMeaning: existing.exampleMeaning || (existing.example && existing.example !== example ? '' : value.exampleMeaning.trim()),
        note: existing.note || value.note.trim(),
        source: existing.source || value.source.trim(),
      })
      const changed = entry.sceneIds.length !== existing.sceneIds.length ||
        (['reading', 'meaning', 'example', 'exampleMeaning', 'note', 'source'] as const).some(field => entry[field] !== existing[field])
      if (changed) {
        entry.updatedAt = now.toISOString()
        await database.entries.put(entry)
      }
      results.push({ entry, previous: existing, status: changed ? 'updated' : 'existing' })
    }
    return results
  })
}

/** 只撤回本次写入。已有后续修改、复习或读物关联时不删除新词。 */
export async function undoCollection(results: CollectionResult[], database = db) {
  return database.transaction('rw', [database.entries, database.reviewLog, database.stories], async () => {
    const changed = results.filter(item => item.status !== 'existing')
    const added = new Set(changed.filter(item => item.status === 'added').map(item => item.entry.id))
    const linked = added.size && (await database.reviewLog.where('entryId').anyOf([...added]).count()
      || await database.stories.filter(story => story.entryIds.some(id => added.has(id))).count())
    const current = await database.entries.bulkGet(changed.map(item => item.entry.id))
    if (linked || changed.some(({ entry }, i) => JSON.stringify(current[i]) !== JSON.stringify(entry))) {
      throw new Error('词条已被修改、复习或用于读物，无法撤销本次收录。')
    }
    await database.entries.bulkDelete([...added])
    await database.entries.bulkPut(changed.flatMap(({ previous }) => previous ? [{ ...previous, updatedAt: new Date().toISOString() }] : []))
  })
}

const cloneFields = ['text', 'reading', 'meaning', 'example', 'exampleMeaning', 'note'] as const
/**
 * 合并旧版误存的重复词条：内容完全相同时留最早的一条，把场景和收藏并过去。
 * 只删没复习过的副本，而且每台设备留下的都是同一条。连着 GitHub 时要在同步之后做：
 * 别的设备可能已经手动删掉了其中一条，先拉下来才不会把剩下的那条也删掉。
 */
export async function mergeClones(database = db, now = new Date()) {
  const clones = async () => {
    const groups = new Map<string, Entry[]>()
    for (const entry of await database.entries.toArray()) {
      const key = JSON.stringify(cloneFields.map(name => entry[name]))
      const group = groups.get(key)
      if (group) group.push(entry)
      else groups.set(key, [entry])
    }
    return [...groups.values()].filter(group => group.length > 1)
  }
  // 启动时会调用：先只读检查，不和其他页面抢写入。
  if (!(await clones()).length) return 0
  return database.transaction('rw', [database.entries, database.reviewLog], async () => {
    let removed = 0
    for (const group of await clones()) {
      const [keep, ...rest] = group.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || (a.id < b.id ? -1 : 1))
      const fresh = rest.filter(entry => entry.card.state === 0 && entry.card.reps === 0)
      const reviewed = new Set((await database.reviewLog.where('entryId').anyOf(fresh.map(entry => entry.id)).toArray()).map(log => log.entryId))
      const copies = fresh.filter(entry => !reviewed.has(entry.id))
      if (!copies.length) continue
      const sceneIds = [...new Set([keep!, ...copies].flatMap(entry => entry.sceneIds))]
      const starred = keep!.starred || copies.some(entry => entry.starred)
      if (sceneIds.length !== keep!.sceneIds.length || starred !== keep!.starred) await database.entries.put({ ...keep!, sceneIds, starred, updatedAt: now.toISOString() })
      await database.entries.bulkDelete(copies.map(entry => entry.id))
      removed += copies.length
    }
    return removed
  })
}

/** 批量收录在一个事务内完成。已有的表达不重复添加，只补上场景。 */
export async function addBatch(items: { text: string; meaning: string; reading?: string }[], sceneIds: string[], source: string, database = db, now = new Date()) {
  return database.transaction('rw', database.entries, async () => {
    let added = 0
    let merged = 0
    for (const item of items) {
      const [existing] = await findSame(item.text, database)
      if (existing) {
        const scenes = [...new Set([...existing.sceneIds, ...sceneIds])]
        if (scenes.length !== existing.sceneIds.length || (!existing.meaning && item.meaning)) {
          await database.entries.put({ ...existing, sceneIds: scenes, meaning: existing.meaning || item.meaning, updatedAt: now.toISOString() })
        }
        merged++
        continue
      }
      await database.entries.add(build({
        text: item.text, reading: item.reading ?? '', meaning: item.meaning, example: '', exampleMeaning: '', note: '', source, sceneIds,
      }, now))
      added++
    }
    return { added, merged }
  })
}

export type EntryFilter = { query?: string; sceneId?: string; mastery?: Mastery | ''; kind?: EntryKind | ''; starred?: boolean }
export type EntrySort = 'recent' | 'due' | 'text'

export function filterEntries(entries: Entry[], filter: EntryFilter, sort: EntrySort = 'recent') {
  const matched = filter.query?.trim() ? new Set(searchEntries(entries, filter.query).map(hit => hit.entry)) : undefined
  const result = entries.filter(entry => {
    if (matched && !matched.has(entry)) return false
    if (filter.sceneId === '-') { if (entry.sceneIds.length) return false }
    else if (filter.sceneId && !entry.sceneIds.includes(filter.sceneId)) return false
    if (filter.mastery && mastery(entry.card) !== filter.mastery) return false
    if (filter.kind && entry.kind !== filter.kind) return false
    return !filter.starred || entry.starred
  })
  const order: Record<EntrySort, (a: Entry, b: Entry) => number> = {
    recent: (a, b) => b.createdAt.localeCompare(a.createdAt),
    due: (a, b) => a.due.localeCompare(b.due),
    text: (a, b) => (a.reading || a.text).localeCompare(b.reading || b.text, 'ja'),
  }
  return result.sort(order[sort])
}

/** 把 extra 中原来没有的行追加到 note 后面。 */
export function appendLines(note: string, extra: string) {
  const lines = note.split('\n').map(line => line.trim()).filter(Boolean)
  for (const line of extra.split('\n').map(value => value.trim()).filter(Boolean)) {
    if (!lines.includes(line)) lines.push(line)
  }
  return lines.join('\n')
}

/** 需要补中文意思的表达：没有意思，或只有旧版留下的英文义项。 */
export function needsMeaning(entry: Pick<Entry, 'meaning'>) {
  return !entry.meaning.trim() || entry.meaning.startsWith('（英）')
}

type MeaningUndo = { at: string; rows: { id: string; meaning: string; reading: string; note: string; example?: string; exampleMeaning?: string }[] }

/** 批量写入核对过的中文意思（一个事务），并记下原值，可以撤销。 */
export type MeaningPatch = { id: string; meaning: string; reading: string; example?: string; exampleMeaning?: string; note?: string }

/** 批量写入核对过的中文意思；例句只在原来没有时补上，备注追加没有的行。 */
export async function applyMeanings(items: MeaningPatch[], database = db, now = new Date()) {
  return database.transaction('rw', [database.entries, database.settings], async () => {
    const undo: MeaningUndo = { at: now.toISOString(), rows: [] }
    for (const item of items) {
      const entry = await database.entries.get(item.id)
      if (!entry) continue
      undo.rows.push({ id: entry.id, meaning: entry.meaning, reading: entry.reading, note: entry.note, example: entry.example, exampleMeaning: entry.exampleMeaning })
      const example = entry.example || item.example?.trim() || ''
      await database.entries.put(entrySchema.parse({
        ...entry, meaning: item.meaning.trim(), reading: entry.reading || item.reading.trim(),
        example, exampleMeaning: entry.example ? entry.exampleMeaning : item.exampleMeaning?.trim() ?? '',
        note: appendLines(entry.note, item.note ?? '').slice(0, 2000),
        updatedAt: now.toISOString(),
      }))
    }
    await database.settings.put({ id: 'meaning-undo', value: undo })
    return undo.rows.length
  })
}

export async function undoMeanings(database = db) {
  return database.transaction('rw', [database.entries, database.settings], async () => {
    const row = await database.settings.get('meaning-undo')
    if (!row) return 0
    const undo = row.value as MeaningUndo
    for (const item of undo.rows) {
      const entry = await database.entries.get(item.id)
      if (entry) await database.entries.put({ ...entry, meaning: item.meaning, reading: item.reading, note: item.note, example: item.example ?? entry.example, exampleMeaning: item.exampleMeaning ?? entry.exampleMeaning, updatedAt: new Date().toISOString() })
    }
    await database.settings.delete('meaning-undo')
    return undo.rows.length
  })
}

type EnglishUndo = { at: string; rows: { id: string; meaning: string; note: string }[] }
const englishLine = /^英：.*$/gmu

/**
 * 去掉旧版迁移留下的英文：「（英）…」开头的意思清空，备注里「英：」开头的行删除。
 * 只运行一次；原值记在 settings 的 english-undo，可以撤销。
 */
export async function dropEnglish(database = db, now = new Date()) {
  if (await database.settings.get('english-dropped')) return 0
  return database.transaction('rw', [database.entries, database.settings], async () => {
    if (await database.settings.get('english-dropped')) return 0
    const undo: EnglishUndo = { at: now.toISOString(), rows: [] }
    await database.entries.toCollection().modify(entry => {
      const meaning = entry.meaning.startsWith('（英）') ? '' : entry.meaning
      const note = entry.note.replace(englishLine, '').replace(/\n{2,}/gu, '\n').trim()
      if (meaning === entry.meaning && note === entry.note) return
      undo.rows.push({ id: entry.id, meaning: entry.meaning, note: entry.note })
      entry.meaning = meaning
      entry.note = note
      entry.updatedAt = undo.at
    })
    if (undo.rows.length) await database.settings.put({ id: 'english-undo', value: undo })
    await database.settings.put({ id: 'english-dropped', value: undo.at })
    return undo.rows.length
  })
}

/** 撤销 dropEnglish：只还原之后没有再改过的条目。 */
export async function undoDropEnglish(database = db) {
  return database.transaction('rw', [database.entries, database.settings], async () => {
    const row = await database.settings.get('english-undo')
    if (!row) return 0
    const undo = row.value as EnglishUndo
    let restored = 0
    for (const item of undo.rows) {
      const entry = await database.entries.get(item.id)
      if (!entry || entry.updatedAt !== undo.at) continue
      await database.entries.put({ ...entry, meaning: item.meaning, note: item.note, updatedAt: new Date().toISOString() })
      restored++
    }
    await database.settings.delete('english-undo')
    return restored
  })
}
