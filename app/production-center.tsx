import React,{useEffect,useState} from 'react'
import type {Access} from './access'
import {departments} from '../lib/departments'
export async function productionRequest(access:Access,path:string,body?:object,signal?:AbortSignal){
 const r=await fetch(path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json','X-Nexus':'hub','X-Nexus-Account':String(access.user.id),'X-Nexus-Office':access.office},...(body?{body:JSON.stringify(body)}:{}),signal})
 const value=await r.json();if(!r.ok)throw Error(value.error||'request_failed');return value
}
export function BillingCenter({access}:{access:Access}){
 const [data,setData]=useState<any>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false)
 async function load(){try{setData(await productionRequest(access,'/api/billing'))}catch(e){setError((e as Error).message)}}
 useEffect(()=>{void load()},[access.office,access.user.id])
 async function act(op:string,plan?:string){setBusy(true);setError('');try{const value=await productionRequest(access,'/api/billing',{op,...(plan?{plan}:{})});if(value.url){const url=new URL(value.url);if(url.protocol!=='https:'||!['checkout.stripe.com','billing.stripe.com'].includes(url.hostname))throw Error('Invalid Stripe URL');location.assign(url.href)}else{await load();setError('Checkout status: '+value.status)}}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 return <section className="ncc-panel"><h2>SaaS &amp; Billing</h2><p>Stripe test mode only. No real charges. Plan entitlements and usage are separate from provider costs.</p>{error&&<p role="alert">{error}</p>}{data&&<>
 <div className="ncc-cost-grid"><article><span>Plan</span><b>{data.plan}</b><small>{data.status}</small></article><article><span>Enforcement</span><b>{data.enforced?'Enabled':'Legacy access'}</b></article><article><span>Measured model tokens this month</span><b>{data.tokens.measured?data.tokens.tokens:'Unknown'}</b><small>{data.tokens.measured}/{data.tokens.responses} measured responses</small></article></div>
 <h3>Monthly usage entitlements</h3><div className="ncc-marketplace-cards">{Object.entries(data.limits||{}).map(([name,limit])=><article key={name} className="ncc-marketplace-card"><strong>{name}</strong><span>{data.usage.find((u:any)=>u.kind===name)?.units||0} / {String(limit)}</span></article>)}</div>
 {data.configured?<><h3>Test subscription</h3>{data.plans.map((p:string)=><button disabled={busy||!!data.checkout||data.status==='active'||data.status==='trialing'} key={p} onClick={()=>void act('checkout',p)}>Test checkout: {p}</button>)}{data.portal&&<button disabled={busy} onClick={()=>void act('portal')}>Open test customer portal</button>}{data.checkout&&<button disabled={busy} onClick={()=>void act('reconcile')}>Check pending test checkout ({data.checkout.state})</button>}</>:<p>Stripe test credentials and price IDs have not been configured.</p>}
 <h3>Verified test invoices</h3>{data.invoices.length?<div className="ncc-records">{data.invoices.map((i:any)=><article key={i.id}><strong>{i.id}</strong><p>{i.status} · {i.amount_paid} {i.currency.toUpperCase()} minor units paid / {i.amount_due} due</p></article>)}</div>:<p>No verified invoices.</p>}
 </>}<button disabled={busy} onClick={()=>void load()}>Refresh billing</button></section>
}
export function CollaborationCenter({access}:{access:Access}){
 const [data,setData]=useState<any>({}),[catalog,setCatalog]=useState<any>({}),[message,setMessage]=useState(''),[busy,setBusy]=useState(false)
 const [source,setSource]=useState(''),[target,setTarget]=useState(''),[agent,setAgent]=useState(''),[connector,setConnector]=useState(''),[department,setDepartment]=useState(''),[read,setRead]=useState(true),[draft,setDraft]=useState('')
 const [provider,setProvider]=useState('Google Calendar'),[resource,setResource]=useState('primary')
 async function load(){try{const [a,b]=await Promise.all([productionRequest(access,'/api/collaboration'),productionRequest(access,'/api/batch8')]);setData(a);setCatalog(b)}catch(e){setMessage((e as Error).message)}}
 useEffect(()=>{void load()},[access.office,access.user.id])
 async function act(body:object){setBusy(true);setMessage('');try{await productionRequest(access,'/api/collaboration',body);await load();setMessage('Saved')}catch(e){setMessage((e as Error).message)}finally{setBusy(false)}}
 async function oauth(){setBusy(true);try{const result=await productionRequest(access,'/api/connector/oauth',{provider,resource});const u=new URL(result.url);if(u.protocol!=='https:'||!['accounts.google.com','login.microsoftonline.com'].includes(u.hostname))throw Error('Invalid OAuth URL');location.assign(u.href)}catch(e){setMessage((e as Error).message)}finally{setBusy(false)}}
 return <div className="ncc-learning-form"><h3>Automatic department collaboration</h3><p>Explicit directed links pass completed work to another enabled department. Cycles and excessive fan-out are blocked. Shared work is untrusted context.</p>
 <label>From department<select value={source} onChange={e=>setSource(e.target.value)}><option value="">Select enabled department</option>{(catalog.departments||[]).filter((d:any)=>d.enabled&&!d.revoked_at).map((d:any)=><option key={d.department} value={d.department}>{departments.find(x=>x[0]===d.department)?.[1]||d.department}</option>)}</select></label>
 <label>To department<select value={target} onChange={e=>setTarget(e.target.value)}><option value="">Select enabled department</option>{(catalog.departments||[]).filter((d:any)=>d.enabled&&!d.revoked_at&&d.department!==source).map((d:any)=><option key={d.department} value={d.department}>{departments.find(x=>x[0]===d.department)?.[1]||d.department}</option>)}</select></label>
 <button disabled={busy||!source||!target} onClick={()=>void act({op:'link',source,target})}>Authorize collaboration</button>
 {(data.links||[]).map((l:any)=><article key={l.id}><strong>{l.source} → {l.target}</strong> {l.revoked_at?'Revoked':<button disabled={busy} onClick={()=>void act({op:'unlink',id:l.id})}>Revoke link</button>}</article>)}
 <h3>Automatic agent connector permissions</h3>
 <label>Agent<select value={agent} onChange={e=>setAgent(e.target.value)}><option value="">Select agent</option>{(catalog.agents||[]).filter((a:any)=>a.enabled&&!a.revokedAt).map((a:any)=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
 <label>Connector<select value={connector} onChange={e=>setConnector(e.target.value)}><option value="">Select connection</option>{(catalog.connectors||[]).filter((c:any)=>!c.revoked_at).map((c:any)=><option key={c.id} value={c.id}>{c.provider} · {c.resource}</option>)}</select></label>
 <label>Scope<select value={department} onChange={e=>setDepartment(e.target.value)}><option value="">Only non-department runs</option>{(catalog.departments||[]).filter((d:any)=>d.agent_id===agent&&d.enabled&&!d.revoked_at).map((d:any)=><option key={d.department} value={d.department}>{d.department}</option>)}</select></label>
 <label><input type="checkbox" checked={read} onChange={e=>setRead(e.target.checked)}/>Automatic read on each run</label>
 <label>Optional exact mutation draft (never executed without human approval)<textarea maxLength={4000} value={draft} onChange={e=>setDraft(e.target.value)}/></label>
 <button disabled={busy||!agent||!connector||(!read&&!draft)} onClick={()=>void act({op:'grant',agentId:agent,connectorId:connector,department,read,...(draft?{draft}:{})})}>Save agent grant</button>
 {(data.grants||[]).map((g:any)=><article key={g.id}><strong>{(catalog.agents||[]).find((a:any)=>a.id===g.agent_id)?.name||g.agent_id} · {(catalog.connectors||[]).find((c:any)=>c.id===g.connector_id)?.provider||g.connector_id}</strong><p>{g.department||'Non-department'} · {g.allow_read?'read ':''}{g.allow_draft?'approval draft':''}</p>{g.revoked_at?'Revoked':<button disabled={busy} onClick={()=>void act({op:'revokeGrant',id:g.id})}>Revoke grant</button>}</article>)}
 <h3>OAuth connection (read-only)</h3><label>Provider<select value={provider} onChange={e=>setProvider(e.target.value)}>{['Google Calendar','Microsoft Teams','Microsoft Outlook'].map(p=><option key={p}>{p}</option>)}</select></label><label>Resource<input value={resource} onChange={e=>setResource(e.target.value)} maxLength={300}/></label><button disabled={busy||!resource} onClick={()=>void oauth()}>Connect with OAuth</button>
 <p>OAuth uses consent, PKCE and encrypted automatic refresh. A failed or uncertain refresh requires reconnection. Other connector tokens remain manually registered.</p>
 {message&&<p role="status">{message}</p>}<button disabled={busy} onClick={()=>void load()}>Refresh collaboration</button></div>
}
