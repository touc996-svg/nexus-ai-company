import { randomUUID } from 'node:crypto'
import { semanticChunks } from './text-chunks.ts'
import { type SQL } from './db.ts'
import { indexDocumentGraph } from './graph.ts'
import type { Vault } from './security.ts'

type KnowledgeSource = { id: string; title: string; text: string }

export async function loadKnowledgeSources(
  q: SQL,
  box: Vault,
  office: string,
  audience: 'customer' | 'staff',
): Promise<KnowledgeSource[]> {
  const documents = await q(
    `SELECT id,title,audience,payload,version FROM knowledge
     WHERE office=$1 AND ($2<>'customer' OR audience='customer')
     ORDER BY updated DESC LIMIT 100`,
    [office, audience],
  )
  if (!documents.length) return []

  const chunks = await q(
    `SELECT c.id,c.source_id,c.payload FROM nexus_knowledge_chunks c
     JOIN knowledge k ON k.id=c.source_id AND k.version=c.version
     WHERE c.office=$1 AND c.source_id=ANY($2::text[])
       AND ($3<>'customer' OR c.audience='customer')
     ORDER BY c.source_id,c.chunk_index`,
    [office, documents.map((document) => String(document.id)), audience],
  )
  const bySource = new Map<string, string[]>()
  for (const chunk of chunks) {
    const text = box.open('knowledge-chunk:' + chunk.id, chunk.payload)
    const source = bySource.get(String(chunk.source_id)) || []
    source.push(text)
    bySource.set(String(chunk.source_id), source)
  }
  return documents.map((document) => ({
    id: String(document.id),
    title: String(document.title),
    text: bySource.get(String(document.id))?.join('\n') ??
      box.open('knowledge:' + document.id, document.payload),
  }))
}

export async function storeKnowledgeVersion(
  q: SQL,
  box: Vault,
  office: string,
  uid: number,
  document: { id: string; version: number; title: string; audience: 'customer' | 'staff'; payload: string },
  now: number,
) {
  const historyId = randomUUID()
  await q(
    `INSERT INTO nexus_knowledge_versions(id,office,source_id,version,title,audience,payload,created_by,created_at)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [historyId, office, document.id, document.version, document.title, document.audience, document.payload, uid, now],
  )
  const text = box.open('knowledge:' + document.id, document.payload)
  await indexDocumentGraph(q, office, { id: document.id, title: document.title, text }, now)
  const chunks = semanticChunks(text)
  for (const [chunkIndex, chunk] of chunks.entries()) {
    const id = randomUUID()
    await q(
      `INSERT INTO nexus_knowledge_chunks(id,office,source_id,version,chunk_index,audience,payload,created_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
      [id, office, document.id, document.version, chunkIndex, document.audience, box.seal('knowledge-chunk:' + id, chunk), now],
    )
  }
}
