import Ajv2020 from 'ajv/dist/2020'
import schema from '../../schemas/ai-import.schema.json'
import { db } from './db'
import { loadPreparation, savePreparation } from './inbox-draft'
import type { Inbox } from './model'
import type { Candidate } from './organize'

const validate = new Ajv2020({ allErrors: true }).compile<{ schemaVersion: 1; items: Candidate[] }>(schema)

export function makePrompt(entry: Inbox) {
  return [
    '整理下面这条日语资料。只返回符合附带 JSON Schema 的 JSON，不要臆测读音或词义。',
    '保留不同词义，不确定的读音填 null。所有候选必须使用给定 inboxId。',
    JSON.stringify({ inboxId: entry.id, raw: entry.raw, source: entry.source }),
    JSON.stringify(schema),
  ].join('\n\n')
}

export function makeBatchPrompt(entries: Inbox[]) {
  return [
    '整理以下已明确选择的日语原文。只返回符合附带 JSON Schema 的 JSON。',
    '为每条原文生成至少一个候选。候选须使用对应的 inboxId。保留不同词义。不确定的读音填 null。',
    JSON.stringify(entries.map(({ id, raw, source }) => ({ inboxId: id, raw, source }))),
    JSON.stringify(schema),
  ].join('\n\n')
}

export function parseBatchCandidates(text: string, ids: string[]) {
  const value: unknown = JSON.parse(text)
  if (!validate(value)) throw new Error('候选 JSON 无效：' + (validate.errors?.map(error => (error.instancePath || '/') + ' ' + error.message).slice(0, 4).join('；') || '结构不符合规范'))
  const groups = new Map(ids.map(id => [id, [] as Candidate[]]))
  for (const candidate of value.items) {
    const group = groups.get(candidate.inboxId)
    if (!group || !candidate.expression.trim()) throw new Error('候选必须关联所选收件箱记录，且日语表达不能为空。')
    group.push(candidate)
  }
  if ([...groups.values()].some(group => !group.length)) throw new Error('所选原文中有记录缺少候选。')
  return groups
}

export function parseCandidates(text: string, inboxId: string) {
  return parseBatchCandidates(text, [inboxId]).get(inboxId)!
}

export async function saveBatchCandidates(groups: Map<string, Candidate[]>, database = db) {
  return database.transaction('rw', ['inbox', 'sessions'], async () => {
    for (const [id, candidates] of groups) {
      const entry = await database.inbox.get(id)
      if (!entry || !['pending', 'failed'].includes(entry.status) || await loadPreparation(id, database)) {
        throw new Error('有原文已更新或已有草稿。请刷新后重新选择，原数据已保留。')
      }
      await savePreparation(id, { provenance: 'ai', rows: candidates.map(candidate => ({ candidate, selected: true, mergeId: '' })) }, database)
    }
  })
}
