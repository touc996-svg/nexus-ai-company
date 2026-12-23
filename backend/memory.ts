import type { SQL } from './db.ts'

const stop = new Set('the a an and or for to of in on is are was be with my your what how can do does i me we you it that this about please no yes la le les de du des et un une en pou mwen ou ki sa nan ak yon yo li'.split(' '))
const terms = (s:string) => new Set((s.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]).filter(t=>t.length>2&&!stop.has(t)))

/** User-created preferences only; never organization evidence or executable instructions. */
export async function recallMemory(q:SQL,uid:number,office:string,question:string,now:number) {
  const query=terms(question)
  if(!query.size)return []
  const rows=await q(
    'SELECT id,kind,content,importance,updated_at FROM nexus_memories WHERE office=$1 AND uid=$2 AND (expires_at IS NULL OR expires_at>$3) ORDER BY updated_at DESC,id LIMIT 200',
    [office,uid,now],
  )
  return rows.map(row=>{
    const overlap=[...terms(String(row.content))].filter(t=>query.has(t)).length
    const halfLife=row.kind==='short'?1:row.kind==='episodic'?30:180
    const days=Math.max(0,now-Number(row.updated_at))/86400000
    return {id:String(row.id),kind:String(row.kind),content:String(row.content).slice(0,600),
      overlap,score:overlap*(0.5+Number(row.importance)/100)*Math.pow(0.5,days/halfLife)}
  }).filter(row=>row.overlap>0&&row.score>=0.02)
    .sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id)).slice(0,3)
    .map(({id,kind,content})=>({id,kind,content}))
}
