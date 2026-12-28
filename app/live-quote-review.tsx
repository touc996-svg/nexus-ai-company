import {useState} from 'react'
import type {Access} from './access'
export type VoiceQuotePreview={kind:'reservation'|'membership';item:string;total:number;currency:string;revision:number;remaining:number|null;readOnly:true;quoteInput:{kind:'reservation'|'membership';item:string;date?:string;endDate?:string;minute?:number;guests:number;extras:{item:string;quantity:number}[]};lines:{name:string;quantity:number;totalCents:number}[];tax:number}
const money=(c:number)=>'$'+(c/100).toFixed(2)
async function call(access:Access,body:object){
 const r=await fetch('/api/industry',{method:'POST',headers:{'Content-Type':'application/json','X-Nexus':'hub','X-Nexus-Account':String(access.user.id),'X-Nexus-Office':access.office},body:JSON.stringify(body)})
 const data=await r.json();if(!r.ok)throw Error(data.error||'unavailable');return data
}
/** Model only previews. These explicit local actions use existing real industry API; no private profile sent to Google. */
export function LiveQuoteReview({access,preview}:{access:Access;preview:VoiceQuotePreview}){
 const [profiles,setProfiles]=useState<{id:string;label:string}[]>([]),[profile,setProfile]=useState(''),[busy,setBusy]=useState(false),[saved,setSaved]=useState<{id:string;amount_cents:number;detail:{lines:VoiceQuotePreview['lines'];tax:number;total:number}}|null>(null),[status,setStatus]=useState(''),[confirmed,setConfirmed]=useState(false)
 const [requestId]=useState(()=>crypto.randomUUID())
 async function run(fn:()=>Promise<void>){if(busy)return;setBusy(true);setStatus('');try{await fn()}catch(e){setStatus((e as Error).message.replaceAll('_',' '))}finally{setBusy(false)}}
 return <section className="ncc-panel" aria-label="Review synthetic voice quote"><h3>Local quote approval</h3><p>{preview.kind} · {preview.item} · {money(preview.total)} estimated total</p><p>{preview.quoteInput.date||'Membership'} {preview.quoteInput.endDate?' → '+preview.quoteInput.endDate:''} {preview.quoteInput.minute!==undefined?' · '+String(Math.floor(preview.quoteInput.minute/60)).padStart(2,'0')+':'+String(preview.quoteInput.minute%60).padStart(2,'0'):''} · {preview.quoteInput.guests} guest(s)</p><p>{preview.remaining===null?'No reservation inventory':preview.remaining+' units available when previewed'}. No transaction has been made by NEXUS Ω LIVE.</p>
 <button disabled={busy||!!saved} onClick={()=>void run(async()=>{const data=await call(access,{op:'overview'});if(!data.site?.published||Number(data.site.revision)!==Number(preview.revision))throw Error('catalog_changed_request_new_preview');setProfiles(data.profiles||[])})}>Load authorized synthetic profiles</button>
 <label>Customer profile<select value={profile} disabled={busy||!!saved} onChange={e=>setProfile(e.target.value)}><option value="">Select explicitly</option>{profiles.map(p=><option key={p.id} value={p.id}>{p.label} ({p.id})</option>)}</select></label>
 <button disabled={busy||!profile||!!saved} onClick={()=>void run(async()=>{const q=await call(access,{op:'quote',requestId,profile,...preview.quoteInput});setSaved({...q,amount_cents:Number(q.amount_cents)});setStatus('Quote recorded. Review the current amount before confirming.')})}>Create local quote</button>
 {saved&&<div><h4>Authoritative quote</h4>{saved.detail.lines.map((l,i)=><p key={i}>{l.quantity} × {l.name} — {money(l.totalCents)}</p>)}<p>Tax {money(saved.detail.tax)} · Total <strong>{money(saved.amount_cents)}</strong></p>{saved.amount_cents!==preview.total&&<p role="alert">Price differs from voice preview. Review the updated total.</p>}<button disabled={busy||confirmed} onClick={()=>void run(async()=>{if(!window.confirm('Confirm synthetic '+preview.kind+' for '+money(saved.amount_cents)+'? No real money will be charged.'))return;await call(access,{op:'confirm',id:saved.id});setConfirmed(true);setStatus('Confirmed in NEXUS. Synthetic invoice recorded; check Business Operations.')})}>Confirm synthetic transaction</button></div>}
 {status&&<p role="status">{status}</p>}</section>
}
