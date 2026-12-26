import type { SQL } from './db.ts'
import type { Vault } from './security.ts'

const stop = new Set('the a an and or for to of in on is are was be with my your what how can do does i me we you it that this about please no yes la le les de du des et un une en pou mwen ou ki sa nan ak yon yo li'.split(' '))
const terms = (s:string) => new Set((s.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]).filter(t=>t.length>2&&!stop.has(t)))

/** User-created preferences only; never organization evidence or executable instructions. */
export async function recallMemory(q:SQL,box:Vault,uid:number,office:string,question:string,now:number) {
  const query=terms(question)
  if(!query.size)return []
  const rows=await q(
    'SELECT id,office,uid,kind,content,content_box,importance,updated_at FROM nexus_memories WHERE office=$1 AND uid=$2 AND (expires_at IS NULL OR expires_at>$3) ORDER BY updated_at DESC,id LIMIT 200',
    [office,uid,now],
  )
  const opened:Record<string,any>[]=await Promise.all(rows.map(async row=>({...row,content:await openWorkspaceMemory(q,box,row)})))
  return opened.map(row=>{
    const overlap=[...terms(String(row.content))].filter(t=>query.has(t)).length
    const halfLife=row.kind==='short'?1:row.kind==='episodic'?30:180
    const days=Math.max(0,now-Number(row.updated_at))/86400000
    return {id:String(row.id),kind:String(row.kind),content:String(row.content).slice(0,600),
      overlap,score:overlap*(0.5+Number(row.importance)/100)*Math.pow(0.5,days/halfLife)}
  }).filter(row=>row.overlap>0&&row.score>=0.02)
    .sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id)).slice(0,3)
    .map(({id,kind,content})=>({id,kind,content}))
}

/** Bind ciphertext to the user, tenant and immutable row identifier. */
export const memoryPurpose=(row:{office:unknown;uid:unknown;id:unknown})=>'workspace-memory:'+row.office+':'+row.uid+':'+row.id
export async function openWorkspaceMemory(q:SQL,box:Vault,row:Record<string,any>){
 if(row.content_box!==null&&row.content_box!==undefined)return box.open<string>(memoryPurpose(row as any),row.content_box)
 const [locked]=await q('SELECT id,office,uid,content,content_box FROM nexus_memories WHERE id=$1 AND office=$2 AND uid=$3 FOR UPDATE',[row.id,row.office,row.uid])
 if(!locked)throw Error('memory_unavailable')
 if(locked.content_box!==null)return box.open<string>(memoryPurpose(locked as any),locked.content_box)
 const value=String(locked.content)
 await q("UPDATE nexus_memories SET content='',content_box=$1 WHERE id=$2 AND office=$3 AND uid=$4",[box.seal(memoryPurpose(locked as any),value),locked.id,locked.office,locked.uid])
 return value
}
/** Maintenance/migration runs under the same privileged DB connection as key rotation.
 * Each batch is bounded, and the original content is cleared only after sealing. */
export async function encryptLegacyMemories(q:SQL,box:Vault){
 let total=0
 for(;;){
  const rows=await q('SELECT id,office,uid,content,content_box FROM nexus_memories WHERE content_box IS NULL ORDER BY id LIMIT 200 FOR UPDATE')
  if(!rows.length)return total
  for(const row of rows){await q("UPDATE nexus_memories SET content='',content_box=$1 WHERE id=$2 AND office=$3 AND uid=$4",[box.seal(memoryPurpose(row as any),String(row.content)),row.id,row.office,row.uid]);total++}
 }
}
