import { db } from './db'
import { lookupDictionary, type DictionaryEntry } from './dictionary'
import { failPreparation, savePreparation, startPreparation, type InboxPreparation } from './inbox-draft'
import type { Inbox } from './model'
import { draft, normalized, type Candidate } from './organize'

export function dictionaryCandidate(candidate: Candidate, [id, kana, glosses]: DictionaryEntry): Candidate {
  const meanings = [...candidate.meanings]
  for (const en of glosses) {
    if (!meanings.some(meaning => meaning.dictionaryId === id && meaning.en === en)) {
      meanings.push({ zh: '', ja: '', qualifier: '', en, dictionaryId: id })
    }
  }
  return { ...candidate, kana: candidate.kana || kana, meanings }
}

export async function quickPrepare(entry: Pick<Inbox, 'id' | 'raw' | 'source'>, database = db, lookup = lookupDictionary) {
  const token = await startPreparation(entry.id, database)
  try {
    const lines = [...new Set(entry.raw.split(/\r?\n/u).map(line => line.trim()).filter(Boolean))]
    const rows: InboxPreparation['rows'] = []
    let dictionaryUnavailable = false
    for (let offset = 0; offset < lines.length; offset += 8) {
      const batch = await Promise.all(lines.slice(offset, offset + 8).map(async line => {
        const candidate = draft(line, entry.id, entry.source)
        if (candidate.kind === 'context' || candidate.kind === 'grammar') return candidate
        try {
          const entries = await lookup(candidate.expression)
          const match = entries.length === 1 && entries[0][1] && entries[0][2].length
            && (!candidate.kana || normalized(candidate.kana) === normalized(entries[0][1]))
          return match ? dictionaryCandidate(candidate, entries[0]) : candidate
        } catch {
          dictionaryUnavailable = true
          return candidate
        }
      }))
      rows.push(...batch.map(candidate => ({ candidate, selected: true, mergeId: '' })))
    }
    await savePreparation(entry.id, { provenance: 'local', rows }, database, token)
    return { dictionaryUnavailable }
  } catch (error) {
    await failPreparation(entry.id, token).catch(() => undefined)
    throw error
  }
}
