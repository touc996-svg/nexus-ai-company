import React,{useEffect,useState} from 'react'
import type {Access} from './access'
type Agent={id:string,name:string,department:string,task:string,configured:boolean,enabled:boolean,revoked:boolean,assigned:boolean,runs:{status:string,count:number}[]}
type State={cloudModel?:string|null,activationProvider?:'gemini'|'ollama'|null,localModel:string|null,localModelZeroPrice:boolean,agents:Agent[],links:{source:string,target:string}[],created?:number,upgraded?:number}
type Report={cases:number,passed:number,failed:number,failures:{id:string,expected:unknown,actual:unknown}[],note:string}
export function IndustryWorkforce({access}:{access:Access}){
 const [state,setState]=useState<State|null>(null),[report,setReport]=useState<Report|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false)
 const request=async(body:object)=>{
  const r=await fetch('/api/industry/workforce',{method:'POST',headers:{'Content-Type':'application/json','X-Nexus':'hub','X-Nexus-Account':String(access.user.id),'X-Nexus-Office':access.office},body:JSON.stringify(body)})
  const value=await r.json();if(!r.ok)throw Error(value.error||'unavailable');return value
 }
 useEffect(()=>{let current=true
  request({op:'list'}).then(v=>{if(current)setState(v)}).catch(e=>{if(current)setError(e.message)})
  return()=>{current=false}
 },[access.office,access.user.id])
 const perform=async(op:'activate'|'list'|'evaluate')=>{
  setBusy(true);setError('')
  try{const v=await request(op==='activate'?{op,confirmSynthetic:true}:{op});if(op==='evaluate')setReport(v);else setState(v)}
  catch(e){setError((e as Error).message)}finally{setBusy(false)}
 }
 return <section className="ind-workbench ncc-panel"><h2>Demo workforce</h2>
 <p>Published, revocable custom agents use the existing Agent Operations runtime and scoped company knowledge. Activation installs no external tools, starts no scheduled jobs, and gives each role a zero-dollar ceiling and 12 calls per month.</p>
 {state&&<><p>{state.agents.filter(a=>a.enabled).length} / {state.agents.length} agents enabled · {state.agents.filter(a=>a.assigned).length} department leads assigned</p>
 <p>Cloud synthetic workforce: {state.cloudModel||'Not configured'}. {state.cloudModel?'Only fixed role tasks and public fictional catalog are sent; typed messages and private records stay local.':''}</p><p>Configured loopback Ollama model: {state.localModel||'Not available'}. {state.localModelZeroPrice?'Zero provider rates configured.':'Set explicit zero local model rates before model calls; unpriced and billable calls fail closed.'}</p>
 <button disabled={busy||!state.localModel&&!state.cloudModel} onClick={()=>{if(window.confirm('Activate fictional staff assistants and install eligible bounded department delegation links? Existing disabled, replaced or revoked records will not be overwritten.'))void perform('activate')}}>Activate demo workforce</button>
 {state.created!==undefined&&<p role="status">Newly activated: {state.created} · switched untouched active roles: {state.upgraded||0}</p>}
 <p>Authorized delegation: {state.links.map(l=>l.source+' → '+l.target).join(', ')||'None'}</p>
 <div className="ind-metrics">{state.agents.map(a=><article key={a.id}><strong>{a.name}</strong><p>{a.department} · {a.revoked?'Revoked':a.enabled?'Enabled':a.configured?'Disabled':'Not configured'}{a.assigned?' · Department lead':''}</p><p>{a.task}</p><small>{a.runs.map(r=>r.status+': '+r.count).join(' · ')||'No recorded runs'}</small></article>)}</div>
 </>}
 <button disabled={busy} onClick={()=>void perform('list')}>Refresh workforce</button>{' '}
 <button disabled={busy} onClick={()=>void perform('evaluate')}>Run catalog quote evaluation (250 cases)</button>
 {report&&<div role="status"><strong>{report.passed} / {report.cases} passed · {report.failed} failed</strong><p>{report.note}</p>{report.failures.slice(0,20).map(r=><p key={r.id}>{r.id}: expected {JSON.stringify(r.expected)}, received {JSON.stringify(r.actual)}</p>)}</div>}
 {error&&<p role="alert" className="ind-error">{error.replaceAll('_',' ')}</p>}
 </section>
}
