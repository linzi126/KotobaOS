import Ajv2020 from 'ajv/dist/2020'
import schema from '../../schemas/ai-import.schema.json'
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

export function parseCandidates(text: string, inboxId: string) {
  const value: unknown = JSON.parse(text)
  if (!validate(value)) throw new Error('候选 JSON 无效：' + (validate.errors?.map(error => (error.instancePath || '/') + ' ' + error.message).slice(0, 4).join('；') || '结构不符合规范'))
  if (value.items.some(candidate => candidate.inboxId !== inboxId || !candidate.expression.trim())) {
    throw new Error('候选必须关联当前收件箱记录，且日语表达不能为空。')
  }
  return value.items
}
