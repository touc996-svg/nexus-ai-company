import {ArrowUpRight,ArrowLeft,Search,LayoutGrid,Layers,Cpu,Mic,Network,BriefcaseBusiness,Database,ShieldCheck,ChartNoAxesCombined,Workflow,Globe2,Activity,Boxes,Compass,Users,Radio} from 'lucide-react'
import React,{useEffect,useMemo,useRef,useState} from 'react'
import type {Access} from './access'
import {productionRequest} from './production-center'

const centerIcons=[Compass,Mic,Radio,Network,Workflow,BriefcaseBusiness,ChartNoAxesCombined,Users,Database,Cpu,Activity,Layers,Boxes,Globe2,Workflow,ShieldCheck,Database,ChartNoAxesCombined,Network,Workflow,Globe2,Boxes,ShieldCheck,Layers,Activity]

type Tool={id:string;label:string;capabilityIds:number[];example:unknown;sourceFile:string;testFile:string}
type Capability={id:number;name:string;division:{id:string;name:string};baselineStatus:string;status:string;acceptance:string;center:string;tools:string[];dependsOn:(string|number)[];sourceFiles:string[];testFiles:string[]}
type Catalog={program:string;baselineTree:string;centers:{id:string;title:string}[];capabilities:Capability[];tools:Tool[];limitations:string}
type Activity={counts:Record<string,number>;centers:{id:string;recorded:number;revoked:number;lastRunAt:number|null}[];recent:{id:string;name:string;status:string;createdAt:number;tool:string;centers:string[]}[];sampleLimit:number;scope:string}
type Artifact={id:string;name:string;kind:string;status:string;revision:number;digest:string;document?:{input:{tool:string;parameters:unknown};result:unknown}}

export function SingularityCenter({access,artifacts,refresh,agents,onBranding,relatedModules}:{access:Access;relatedModules?:Record<string,{label:string;open:()=>void}>;onBranding?:()=>void;artifacts:Artifact[];refresh:()=>Promise<void>;agents:{id:string;name:string}[]}){
 const [catalog,setCatalog]=useState<Catalog|null>(null),[query,setQuery]=useState(''),[center,setCenter]=useState(''),[division,setDivision]=useState(''),[onlyTools,setOnlyTools]=useState(false),[page,setPage]=useState(0)
 const [view,setView]=useState<'directory'|'workbench'>('directory')
 const [centerSearch,setCenterSearch]=useState(''),[toolScope,setToolScope]=useState(true)
 const [toolId,setToolId]=useState(''),[name,setName]=useState(''),[parameters,setParameters]=useState(''),[result,setResult]=useState<Artifact|null>(null),[parent,setParent]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false)
 const [agent,setAgent]=useState(''),[objective,setObjective]=useState(''),[notice,setNotice]=useState('')
 const current=useRef<AbortController|null>(null)
 const [activity,setActivity]=useState<Activity|null>(null),[activityError,setActivityError]=useState('')
 useEffect(()=>{
  const ctrl=new AbortController()
  setCatalog(null);setError('');setResult(null);setView('directory')
  productionRequest(access,'/api/omega',{op:'singularityCatalog'},ctrl.signal).then(value=>{if(!ctrl.signal.aborted)setCatalog(value)}).catch(e=>{if(!ctrl.signal.aborted)setError(String(e.message))})
  return ()=>{ctrl.abort();current.current?.abort()}
 },[access.office,access.user.id])
 useEffect(()=>{
  const ctrl=new AbortController()
  setActivity(null);setActivityError('')
  productionRequest(access,'/api/omega',{op:'singularityActivity'},ctrl.signal).then(value=>{if(!ctrl.signal.aborted)setActivity(value)}).catch(e=>{if(!ctrl.signal.aborted)setActivityError(String(e.message))})
  return ()=>ctrl.abort()
 },[access.office,access.user.id,artifacts])
 const filtered=useMemo(()=>catalog?.capabilities.filter(c=>(!center||c.center===center)&&(!division||c.division.id===division)&&(!onlyTools||c.tools.length>0)&&(!query||(''+c.id+' '+c.name+' '+c.acceptance).toLowerCase().includes(query.toLowerCase())))||[],[catalog,center,division,query,onlyTools])
 const divisions=useMemo(()=>Array.from(new Map(catalog?.capabilities.map(c=>[c.division.id,c.division.name])).entries()),[catalog])
 const activeCenter=catalog?.centers.find(c=>c.id===center)
 const centerToolIds=new Set(catalog?.capabilities.filter(c=>!center||c.center===center).flatMap(c=>c.tools))
 const displayedTools=catalog?.tools.filter(t=>!toolScope||!center||centerToolIds.has(t.id)||t.id===toolId)||[]
 const available=catalog?.tools.find(t=>t.id===toolId)
 const editorRef=useRef<HTMLFormElement|null>(null)
 function select(t:Tool,focus=false){setToolId(t.id);setName(t.label);setParameters(JSON.stringify(t.example,null,2));setParent('');setResult(null);setNotice('');setError('');if(focus)requestAnimationFrame(()=>editorRef.current?.scrollIntoView?.({block:'nearest'}))}
 async function invoke(body:object,read=false){
  if(busy)return
  const ctrl=new AbortController();current.current=ctrl;setBusy(true);setError('');setNotice('')
  try{
   const v=await productionRequest(access,'/api/omega',body,ctrl.signal)
   if(ctrl.signal.aborted)return
   if('format' in v&&v.format==='nexus.analysis.v1'){const url=URL.createObjectURL(new Blob([JSON.stringify(v,null,2)],{type:'application/json'}));const link=document.createElement('a');link.href=url;link.download='nexus-analysis-'+v.artifact.id+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);setNotice('Exported the authorized record. Store it securely; the downloaded JSON is not encrypted.')}
   else if(read){setResult(v);setParent('')}
   else if('document' in v){setResult({...v,kind:'analysis',name,digest:'',revision:v.revision});setParent('');setNotice('Recorded. Open the saved record to inspect its digest.');void refresh().catch(()=>{})}
   else{setNotice(v.runId?'Authorized agent review submitted: '+v.runId:'Operation completed.');if(v.status==='revoked')setResult(r=>r?{...r,status:'revoked'}:null);void refresh().catch(()=>{})}
  }catch(e){if(!ctrl.signal.aborted)setError((e as Error).message==='reauth'?'Verify recent administrative access and then manually retry.':(e as Error).message)}
  finally{if(current.current===ctrl){setBusy(false);current.current=null}}
 }
 function submit(e:React.FormEvent){
  e.preventDefault();if(!available||busy)return
  let parsed:unknown;try{parsed=JSON.parse(parameters)}catch{setError('Enter valid JSON parameters.');return}
  void invoke({op:'create',name,document:{kind:'analysis',input:{tool:toolId,parameters:parsed}},...(parent?{previous:parent}:{})})
 }
 if(!catalog)return <section className="ncc-panel"><h2>Singularity capability center</h2>{error?<p role="alert">{error}</p>:<p role="status">Loading the authorized capability inventory…</p>}</section>
 return <section className="ncc-panel singularity-center">
  <header className="singularity-hero"><div><p className="singularity-eyebrow">ΩMEGA / INTELLIGENCE WORKSPACE</p><h2>Singularity Intelligence &amp; Evidence</h2><p>{catalog.capabilities.length} original objectives · {divisions.length} divisions · {catalog.centers.length} mapped centers</p></div><div className="singularity-orbit" aria-hidden="true"><i/><i/><b>Ω</b></div></header>
  <div className="ncc-cost-grid">
   <article><span>Available local tools</span><b>{catalog.tools.length}</b><small>Deterministic, bounded execution</small></article>
   <article><span>Objectives linked to new tools</span><b>{catalog.capabilities.filter(c=>c.tools.length).length}</b><small>Partial evidence, not completed objectives</small></article>
   <article><span>Recent analysis artifacts</span><b>{artifacts.filter(a=>a.kind==='analysis').length}</b><small>Recent workspace records, not lifetime total</small></article>
  </div>
  <p>{catalog.limitations}</p>
  <div className="singularity-console omega-center-browser" data-view={view}><section className="singularity-directory" aria-label="Intelligence Center directory" hidden={view!=='directory'}>
   <header className="omega-directory-header"><div><h3>Intelligence Centers</h3><p>Choose a center to inspect its tools and evidence.</p></div><label><Search size={17}/> Find center<input value={centerSearch} onChange={e=>setCenterSearch(e.target.value)} placeholder="Search 25 centers"/></label></header>
   <p>{activity?activity.scope:activityError?'Center activity unavailable: '+activityError:'Loading scoped analysis activity…'}</p>
   {activity&&<p>Recorded: {activity.counts.recorded||0} · Revoked: {activity.counts.revoked||0}</p>}
   <nav className="singularity-center-grid" aria-label="Intelligence centers">
    <button type="button" aria-pressed={!center} disabled={busy} onClick={()=>{setCenter('');setDivision('');setQuery('');setOnlyTools(false);setPage(0);setView('workbench')}}><div className="omega-center-card-top"><LayoutGrid size={24}/><ArrowUpRight size={17}/></div><strong>All intelligence centers</strong><span>Complete registry</span></button>
    {catalog.centers.filter(c=>c.title.toLowerCase().includes(centerSearch.toLowerCase())).map(c=>{
     const objectives=catalog.capabilities.filter(o=>o.center===c.id),stats=activity?.centers.find(a=>a.id===c.id)
     const available=new Set(objectives.flatMap(o=>o.tools)).size
     const CenterIcon=centerIcons[Number(c.id.slice(1))-1]||Cpu
     return <button type="button" key={c.id} aria-pressed={center===c.id} disabled={busy} onClick={()=>{setCenter(c.id);setDivision('');setQuery('');setOnlyTools(false);setPage(0);setView('workbench')}}>
      <div className="omega-center-card-top"><CenterIcon size={24}/><ArrowUpRight size={17}/></div><strong>{c.title}</strong><div className="omega-center-card-counts"><span><b>{objectives.length}</b> objectives</span><span><b>{available}</b> tools</span></div>
      <small>{stats?stats.recorded+' recorded / '+stats.revoked+' revoked (recent)':activityError?'Activity unavailable':'Loading activity'}</small>
      {stats?.lastRunAt&&<small>Last record: {new Date(stats.lastRunAt).toLocaleString()}</small>}
     </button>
    })}
   </nav>
  </section><div className="singularity-main" hidden={view!=='workbench'}><button type="button" className="ncc-ghost omega-back-centers" disabled={busy} onClick={()=>setView('directory')}><ArrowLeft size={16}/> All centers</button>
   <header className="singularity-active"><div><span>ACTIVE WORKSPACE</span><h3>{activeCenter?.title||'All intelligence centers'}</h3><p>{centerToolIds.size} linked tools · {filtered.length} matching objectives</p></div>{center&&relatedModules?.[center]&&<button className="ncc-ghost" disabled={busy} onClick={relatedModules[center].open}>Open related workspace: {relatedModules[center].label}</button>}</header>
   {center&&<section className="singularity-recent" aria-label="Selected center activity"><h3>{catalog.centers.find(c=>c.id===center)?.title}</h3>
    {activity?.recent.filter(r=>r.centers.includes(center)).map(r=><button type="button" key={r.id} disabled={busy} className="ncc-ghost omega-artifact" onClick={()=>void invoke({op:'get',id:r.id},true)}><span>{r.name}</span><small>{r.status} · {new Date(r.createdAt).toLocaleString()}</small></button>)}
    {activity&&!activity.recent.some(r=>r.centers.includes(center))&&<p>No matching record in the recent {activity.sampleLimit} analyses.</p>}
   </section>}
  <div className="omega-grid singularity-workspace">
   <div className="omega-column">
    <h3>Explore requirements</h3>
    <label>Intelligence center<select value={center} onChange={e=>{setCenter(e.target.value);setPage(0)}}><option value="">All centers</option>{catalog.centers.map(c=><option key={c.id} value={c.id}>{c.title}</option>)}</select></label>
    <label>Division<select value={division} onChange={e=>{setDivision(e.target.value);setPage(0)}}><option value="">All divisions</option>{divisions.map(([id,label])=><option key={id} value={id}>{id} — {label}</option>)}</select></label>
    <label>Find capability<input value={query} onChange={e=>{setQuery(e.target.value);setPage(0)}} placeholder="Name or identifier"/></label>
    <label><input type="checkbox" checked={onlyTools} onChange={e=>{setOnlyTools(e.target.checked);setPage(0)}}/> Show only objectives with new tools</label>
    <p role="status">{filtered.length} matching objectives</p>
    {filtered.slice(page*12,page*12+12).map(c=><details key={c.id} className="singularity-capability"><summary>{c.id}. {c.name}</summary><p>{c.tools.length?'Bounded tool available — full criteria pending':c.status==='bounded_workspace_branding'?'Reviewed workspace branding — full criteria pending':c.baselineStatus==='existing_partial'?'Existing partial implementation — full criteria pending':'Gap or related implementation only'}</p><p>{c.acceptance}</p>{c.id===114&&onBranding&&<button type="button" className="ncc-ghost" onClick={onBranding}>Manage workspace appearance</button>}<small>Dependencies: {c.dependsOn.join(', ')||'None recorded'}</small><div className="omega-actions">{c.tools.map(id=>{const t=catalog.tools.find(x=>x.id===id);return t?<button type="button" className="ncc-ghost" key={id} disabled={busy} onClick={()=>select(t,true)}>{t.label}</button>:null})}</div><details><summary>Prior source references (not verification)</summary><p>{c.sourceFiles.join(', ')||'None'}</p><p>{c.testFiles.join(', ')||'None'}</p></details></details>)}
    <div className="omega-actions"><button disabled={page===0} onClick={()=>setPage(p=>p-1)}>Previous</button><span>Page {page+1} of {Math.max(1,Math.ceil(filtered.length/12))}</span><button disabled={(page+1)*12>=filtered.length} onClick={()=>setPage(p=>p+1)}>Next</button></div>
   </div>
   <div className="omega-column">
    <h3>Run local analysis</h3><p>Use supplied, authorized data. Results are recorded in the existing encrypted artifact store. Examples are illustrative; no live actions are executed.</p>
    <form ref={editorRef} className="ncc-learning-form" onSubmit={submit}>
     {center&&<label><input type="checkbox" checked={toolScope} onChange={e=>setToolScope(e.target.checked)}/> Limit tools to selected center</label>}

     <label>Analysis tool<select value={toolId} disabled={busy} onChange={e=>{const t=catalog.tools.find(t=>t.id===e.target.value);if(t)select(t);else{setToolId('');setParent('');setParameters('')}}}><option value="">Choose a tool</option>{displayedTools.map(t=><option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
     {available&&<><small>Source: {available.sourceFile} · Tests: {available.testFile}</small><label>Record name<input required maxLength={120} value={name} disabled={busy} onChange={e=>setName(e.target.value)}/></label><label>Input (JSON)<textarea required rows={11} className="omega-editor" maxLength={48000} value={parameters} disabled={busy} onChange={e=>setParameters(e.target.value)}/></label><button type="button" className="ncc-ghost" disabled={busy} onClick={()=>setParameters(JSON.stringify(available.example,null,2))}>Load illustrative inputs</button>{parent&&<small>New version of {parent}</small>}<button type="submit" className="ncc-primary" disabled={busy||!name.trim()}>{busy?'Executing…':'Compute & record'}</button></>}
    </form>
    {busy&&<button onClick={()=>{current.current?.abort();current.current=null;setBusy(false);setNotice('Request cancelled locally. Check saved records before retrying; a commit may already have occurred.');void refresh().catch(()=>{})}}>Cancel request</button>}
    {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
    <h3>Saved analysis evidence</h3>
    {artifacts.filter(a=>a.kind==='analysis').map(a=><button key={a.id} className="ncc-ghost omega-artifact" disabled={busy} onClick={()=>void invoke({op:'get',id:a.id},true)}><span>{a.name}</span><small>v{a.revision} · {a.status}</small></button>)}
    {!artifacts.some(a=>a.kind==='analysis')&&<p>No analysis has been recorded in the recent workspace list.</p>}
    {result&&<section aria-label="Analysis result"><h3>{result.name} · v{result.revision}</h3><p>{result.status}{result.digest?' · integrity digest '+result.digest:''}</p><pre className="omega-json">{JSON.stringify(result.document,null,2)}</pre>
     {result.status==='recorded'&&result.document&&<><div className="omega-actions"><button disabled={busy} onClick={()=>void invoke({op:'exportAnalysis',id:result.id})}>Export authorized JSON</button><button disabled={busy} onClick={()=>{const t=catalog.tools.find(t=>t.id===result.document?.input.tool);if(t){setToolId(t.id);setName(result.name);setParameters(JSON.stringify(result.document!.input.parameters,null,2));setParent(result.id)}}}>Edit as new version</button><button disabled={busy} onClick={()=>{if(window.confirm('Revoke future use of this analysis?'))void invoke({op:'revoke',id:result.id})}}>Revoke</button></div>
     <label>Enabled review agent<select value={agent} disabled={busy} onChange={e=>setAgent(e.target.value)}><option value="">Select agent</option>{agents.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label><label>Review objective<input maxLength={500} value={objective} disabled={busy} onChange={e=>setObjective(e.target.value)}/></label><button disabled={busy||!agent||objective.trim().length<3} onClick={()=>void invoke({op:'delegate',id:result.id,agentId:agent,objective,requestId:crypto.randomUUID()})}>Submit authorized review</button><small>Uses existing agent permissions and budgets; no additional tools are granted.</small></>}
    </section>}
   </div>
  </div>
 </div></div>
 </section>
}
