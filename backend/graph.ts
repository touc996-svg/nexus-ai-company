import { randomUUID } from 'node:crypto'
import { type SQL } from './db.ts'

const ignored = new Set([
  'a','an','and','as','at','but','by','for','from','in','into','is','it','of','on','or','our',
  'the','their','this','to','using','we','with',
])

export function extractDocumentEntities(text: string) {
  const candidates = new Map<string, string>()
  for (const sentence of text.split(/(?<=[.!?])\s+|\n+/u)) {
    const matches = [...sentence.matchAll(/[\p{Lu}][\p{L}\p{N}&'.-]*(?:\s+[\p{Lu}][\p{L}\p{N}&'.-]*)*/gu)]
    for (const match of matches) {
      const name = match[0].trim().replace(/\s+/g,' ')
      const firstWord = name.split(' ')[0]
      if (!name || ignored.has(firstWord.toLowerCase()) || (match.index === 0 && !/^[A-Z0-9]{2,}$/u.test(firstWord))) continue
      if (name.length < 2 || name.length > 120) continue
      candidates.set(name.toLocaleLowerCase(), name)
      if (candidates.size >= 40) return [...candidates.values()]
    }
  }
  return [...candidates.values()]
}

/** Remove derived graph data before deleting or replacing the source. */
export async function clearDocumentGraph(q: SQL, office: string, sourceId: string) {
  await q(`DELETE FROM nexus_relationships WHERE office=$1 AND
    (source_document=$2 OR source_id IN (SELECT id FROM nexus_entities WHERE office=$1 AND source_id=$2)
      OR target_id IN (SELECT id FROM nexus_entities WHERE office=$1 AND source_id=$2))`, [office, sourceId])
  await q('DELETE FROM nexus_entities WHERE office=$1 AND source_id=$2', [office, sourceId])
}

/** Derive only documented mentions, not inferred real-world relationships. */
export async function indexDocumentGraph(q: SQL, office: string, source: { id: string; title: string; text: string }, now: number) {
  await clearDocumentGraph(q, office, source.id)
  const documentId = randomUUID()
  await q('INSERT INTO nexus_entities(id,office,name,kind,source_id,created_at) VALUES($1,$2,$3,$4,$5,$6)',
    [documentId, office, source.title, 'document', source.id, now])
  for (const name of extractDocumentEntities(source.text)) {
    const conceptId = randomUUID()
    await q('INSERT INTO nexus_entities(id,office,name,kind,source_id,created_at) VALUES($1,$2,$3,$4,$5,$6)',
      [conceptId, office, name, 'concept', source.id, now])
    await q('INSERT INTO nexus_relationships(id,office,source_id,target_id,kind,source_document,created_at) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [randomUUID(), office, conceptId, documentId, 'document_mentions', source.id, now])
  }
}

export async function graphRelatedSourceIds(q: SQL, office: string, query: string) {
  if (!query.trim()) return []
  // Join current source records so deleted documents cannot contribute stale hits.
  // This is document-mention retrieval, not a claim of semantic relationship extraction.
  const rows = await q(
    `SELECT DISTINCT r.source_document AS id
     FROM nexus_relationships r JOIN nexus_entities e ON e.id=r.source_id AND e.office=r.office
     JOIN knowledge k ON k.id=r.source_document AND k.office=r.office
     WHERE r.office=$1 AND r.kind='document_mentions' AND r.source_document IS NOT NULL
       AND length(e.name)>1 AND position(lower(e.name) in lower($2))>0
     ORDER BY id LIMIT 100`,
    [office,query],
  )
  return rows.map((row) => String(row.id))
}
