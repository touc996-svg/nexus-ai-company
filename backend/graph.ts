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

/** Expand one shared documented concept hop, restricted to the caller's loaded sources. */
export async function graphRelatedSourceIds(q: SQL, office: string, query: string, allowedIds?: string[]) {
  if (!query.trim() || (allowedIds && !allowedIds.length)) return []
  const rows = await q(`SELECT DISTINCT r.source_document AS id, lower(e.name) AS concept
    FROM nexus_relationships r JOIN nexus_entities e ON e.id=r.source_id AND e.office=r.office
    JOIN knowledge k ON k.id=r.source_document AND k.office=r.office
    WHERE r.office=$1 AND r.kind='document_mentions' AND length(e.name)>1
      AND ($2::text[] IS NULL OR r.source_document=ANY($2::text[]))
    ORDER BY id,concept LIMIT 4000`, [office, allowedIds ?? null])
  return expandDocumentMentions(rows.map(row=>({id:String(row.id),concept:String(row.concept)})),query)
}

export function expandDocumentMentions(rows: {id:string;concept:string}[], query:string) {
  const normalized=query.toLowerCase()
  const direct=new Set(rows.filter(r=>r.concept.length>1 && normalized.includes(r.concept.toLowerCase())).map(r=>r.id))
  const concepts=new Set(rows.filter(r=>direct.has(r.id)).map(r=>r.concept.toLowerCase()))
  const related=new Set(rows.filter(r=>concepts.has(r.concept.toLowerCase())&&!direct.has(r.id)).map(r=>r.id))
  return [...direct].sort().concat([...related].sort()).slice(0,100)
}
