import {useEffect,useState} from 'react'
import type {Access} from './access'
type Counts={preferences:number;expired:number;voiceHistory:number}
const options=[['expired','Purge expired preferences'],['preferences','Delete all my saved preferences'],['voiceHistory','Delete my closed local voice history']] as const
async function request(access:Access,body:object){
 const r=await fetch('/api/enterprise',{method:'POST',headers:{'Content-Type':'application/json','X-Nexus':'hub','X-Nexus-Account':String(access.user.id),'X-Nexus-Office':access.office},body:JSON.stringify(body)})
 const data=await r.json();if(!r.ok)throw Error(data.error||'unavailable');return data
}
export function MemoryLifecycle({access,onChange}:{access:Access;onChange:()=>void}){
 const [counts,setCounts]=useState<Counts|null>(null),[busy,setBusy]=useState(false),[status,setStatus]=useState('')
 async function reload(){try{setCounts(await request(access,{op:'memoryLifecycle'}))}catch(e){setStatus((e as Error).message)}}
 useEffect(()=>{void reload()},[access.office,access.user.id])
 return <section className="ncc-panel"><h3>My data lifecycle</h3><p>Only your own records in this workspace. This does not delete provider records, audit logs, invoices, backups or company knowledge. Active voice sessions are excluded.</p>{counts&&<p>Preferences: {counts.preferences} · Expired: {counts.expired} · Closed local conversation turns: {counts.voiceHistory}</p>}<div className="ncc-actions"><button disabled={busy} onClick={()=>void reload()}>Refresh counts</button>{options.map(([target,label])=><button key={target} disabled={busy||!counts||!counts[target]} onClick={async()=>{if(!window.confirm(label+'? This will permanently remove matching records from the active database.'))return;setBusy(true);try{const r=await request(access,{op:'memoryPurge',target,confirm:true});setStatus(r.deleted+' records removed.');await reload();onChange()}catch(e){setStatus((e as Error).message)}finally{setBusy(false)}}}>{label}</button>)}</div>{status&&<p role="status">{status}</p>}</section>
}
