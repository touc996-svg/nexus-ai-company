import React,{useEffect,useRef,useState} from 'react'
import type {Access} from './access'
type Citation={id:string;title:string;version:number;excerpt:string;sha256:string;graphMention:boolean}
type Status={sources:number;eligibleChunks:number;indexedChunks:number;model:string|null;storage:string;role:string}
type SearchResult={method:string;denseAvailable:boolean;vectorState:string;indexedChunks:number;scannedSources:number;results:Citation[]}
export function SynapseCenter({access}:{access:Access}){
 const [status,setStatus]=useState<Status|null>(null),[result,setResult]=useState<SearchResult|null>(null),[query,setQuery]=useState(''),[useLocal,setUseLocal]=useState(false)
 const [notice,setNotice]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[verified,setVerified]=useState<Record<string,string>>({})
 const [labels,setLabels]=useState('[]'),[evaluation,setEvaluation]=useState<any>(null),active=useRef<AbortController|null>(null),generation=useRef(0)
 async function api(body:object,signal:AbortSignal){const r=await fetch('/api/synapse',{method:'POST',headers:{'X-Nexus':'hub','Content-Type':'application/json','X-Nexus-Account':String(access.user.id),'X-Nexus-Office':access.office},body:JSON.stringify(body),signal});const data=await r.json();if(!r.ok)throw Error(data.error||'synapse_unavailable');return data}
 async function act(work:(signal:AbortSignal)=>Promise<void>){active.current?.abort();const ctrl=new AbortController();active.current=ctrl;const own=++generation.current;setBusy(true);setNotice('');setError('');try{await work(ctrl.signal)}catch(e){if(!ctrl.signal.aborted&&own===generation.current)setError(String((e as Error).message))}finally{if(own===generation.current)setBusy(false)}}
 useEffect(()=>{setStatus(null);setResult(null);setQuery('');setVerified({});setEvaluation(null);setLabels('[]');setUseLocal(false);void act(async signal=>{const v=await api({op:'status'},signal);if(!signal.aborted)setStatus(v)});return ()=>{active.current?.abort();generation.current++}},[access.office,access.user.id])
 function refresh(){void act(async signal=>{const v=await api({op:'status'},signal);if(!signal.aborted)setStatus(v)})}
 function search(){void act(async signal=>{setResult(null);setVerified({});const v=await api({op:'search',query,useLocalVectors:useLocal},signal);if(!signal.aborted)setResult(v)})}
 const authorize=status?.role==='manager'
 return <section className="ncc-panel omega-workbench" aria-busy={busy} aria-label="Synapse knowledge search">
  <header><h2>Synapse · Knowledge search & evidence</h2><p>Search current authorized knowledge and documented graph mentions. No external processing.</p></header>
  {status&&<div className="ncc-summary"><p>{status.sources} authorized sources · {status.indexedChunks}/{status.eligibleChunks} indexed local chunks</p><small>{status.model?'Configured local embedding model: '+status.model:'Local embedding model not configured — lexical and graph search available'}</small></div>}
  <form className="stack" onSubmit={e=>{e.preventDefault();search()}}>
   <label>Search authorized knowledge<input value={query} onChange={e=>setQuery(e.target.value)} minLength={2} maxLength={400} required disabled={busy}/></label>
   {!!status?.model&&<label className="omega-check-row"><input type="checkbox" checked={useLocal} onChange={e=>setUseLocal(e.target.checked)} disabled={busy}/> Use local indexed vectors when available</label>}
   <div className="ncc-actions"><button type="submit" className="ncc-primary" disabled={busy||query.trim().length<2}>{busy?'Working…':'Search'}</button><button type="button" className="ncc-ghost" disabled={busy} onClick={refresh}>Refresh index status</button>{busy&&<button type="button" onClick={()=>{active.current?.abort();setBusy(false);setNotice('Request cancelled. An already committed index update is retained.')}}>Cancel request</button>}</div>
  </form>
  {authorize&&status?.model&&<button disabled={busy} onClick={()=>void act(async signal=>{if(!window.confirm('Send missing authorized text chunks to the configured loopback embedding runtime? No cloud provider is called.'))return;const v=await api({op:'index',confirmLocal:true},signal);const next=await api({op:'status'},signal);if(!signal.aborted){setStatus(next);setNotice(v.indexed+' chunks added; '+v.remaining+' currently eligible chunks remaining.')}})}>Index next local batch</button>}
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error.replaceAll('_',' ')}</p>}
  {result&&<div>
   <h3>{result.results.length} matched sources</h3><small>Method: {result.method} · {result.vectorState.replaceAll('_',' ')} · {result.scannedSources} sources considered</small>
   {!result.results.length&&<p>No matching authorized sources.</p>}
   {result.results.map(c=><article key={c.id}><h4>{c.title}</h4><p>{c.excerpt}</p><small>Source {c.id} · version {c.version}{c.graphMention?' · documented graph mention':''}</small><div className="ncc-actions"><button disabled={busy} onClick={()=>void act(async signal=>{const {id,version,excerpt,sha256}=c;const v=await api({op:'verify',citation:{id,version,excerpt,sha256}},signal);if(!signal.aborted)setVerified(x=>({...x,[id]:v.verified?'Current excerpt integrity verified (not independent factual truth).':'Not verified against current authorized source.'}))})}>Verify cited excerpt</button></div>{verified[c.id]&&<p role="status">{verified[c.id]}</p>}</article>)}
  </div>}
  {authorize&&<details><summary>Evaluate retrieval with independently labeled sources</summary><p>Enter a JSON array of case objects with query and relevant (an array of current source IDs). Metrics cover the actual lexical/graph retrieval path; no claims about semantic model accuracy.</p><label>Evaluation cases<textarea rows={4} maxLength={8000} value={labels} onChange={e=>setLabels(e.target.value)}/></label><button disabled={busy} onClick={()=>void act(async signal=>{const cases=JSON.parse(labels);const v=await api({op:'evaluate',cases,topK:4},signal);if(!signal.aborted)setEvaluation(v)})}>Run labeled evaluation</button>{evaluation&&<div><p>{evaluation.caseCount} cases · mean precision@4 {(evaluation.precisionAtK*100).toFixed(1)}% · recall {(evaluation.recall*100).toFixed(1)}% · MRR {evaluation.mrr.toFixed(3)}</p><pre>{JSON.stringify(evaluation.details,null,2)}</pre></div>}</details>}
 </section>
}
