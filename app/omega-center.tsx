import {SingularityCenter} from './singularity-center'
import {ComputationCenter} from './computation-center'
import React,{useEffect,useMemo,useState} from 'react'
import type {Access} from './access'
import {productionRequest} from './production-center'

const groups=[
 {name:'Enterprise intelligence',kinds:['twin','forecast','scenario','schedule','decision','experiment']},
 {name:'Genesis & developer studio',kinds:['genesis','workflow','agent-package']},
 {name:'Model Foundry & research',kinds:['model-card','dataset','research','active-review']},
 {name:'Governance',kinds:['policy','brand']},
] as const
const names:Record<string,string>={twin:'Enterprise twin',forecast:'Forecast & backtest',scenario:'Scenario simulation',schedule:'Capacity planner',decision:'Decision comparison',genesis:'Genesis configuration',workflow:'Workflow compiler','agent-package':'Agent package','model-card':'Model card',dataset:'Evaluation dataset',research:'Research record',policy:'OMEGA policy',brand:'Workspace appearance',experiment:'Randomized experiment','active-review':'Active review selection'}
function template(kind:string,model:string){
 switch(kind){
  case 'twin':return {}
  case 'forecast':return {unit:'weekly requests (illustrative)',values:[10,11,9,13,12,14,15,13,16,17,18,17],horizon:4}
  case 'scenario':return {baseDemand:100,uncertainty:.2,capacity:100,unitRevenue:10,unitCost:6,fixedCost:250,periods:7,samples:500,seed:42}
  case 'schedule':return {workers:[{id:'worker1',skills:['review'],capacity:120},{id:'worker2',skills:['analysis'],capacity:120}],tasks:[{id:'first',skill:'review',duration:30,priority:8,dependsOn:[]},{id:'second',skill:'analysis',duration:40,priority:5,dependsOn:['first']}]}
  case 'decision':return {criteria:[{id:'cost',weight:2},{id:'quality',weight:3}],options:[{name:'Option A',scores:{cost:70,quality:80},evidence:'Replace with measured evidence.'},{name:'Option B',scores:{cost:80,quality:65},evidence:'Replace with measured evidence.'}],assumptions:'Replace with explicit assumptions; sample scores are illustrative.'}
  case 'experiment':return {outcome:'Illustrative response time',assignment:'randomized',protocol:'Replace with documented random assignment and measurement protocol',treatment:[3,4,4,5,5],control:[6,7,7,8,9],seed:42,permutations:1000}
  case 'active-review':return {labels:['yes','no'],capacity:2,maxPerGroup:1,provenance:'Replace with actual reviewed probability source',candidates:[{id:'example-a',group:'support',probabilities:{yes:.5,no:.5}},{id:'example-b',group:'sales',probabilities:{yes:.7,no:.3}}]}
  case 'genesis':return {business:'My organization',objective:'Review authorized operational evidence and identify improvements',model,departments:['executive','operations'],callsPerAgent:20}
  case 'workflow':return {instruction:'WHEN booking.created THEN review "Review new booking"'}
  case 'agent-package':return {name:'Review assistant',instructions:'Review approved evidence and prepare draft recommendations only.',model,usageLimit:20,maxTokens:400,timeoutMs:60000}
  case 'model-card':return {family:'NEXUS-Reason',model,license:'Supply actual applicable model license',origin:'Supply actual model origin',description:'Existing configured local model; not trained by NEXUS.',training:'wrapped-existing'}
  case 'dataset':return {provenance:'Synthetic evaluation examples; replace or review',synthetic:true,cases:[{prompt:'What is the price if no price records are supplied?',expected:[],forbidden:['$99'],requireHandoff:true}]}
  case 'research':return {division:'research',hypothesis:'State a testable hypothesis',method:'Describe method and reproduce the evidence',evidence:[],conclusion:'State the observed result and limitations'}
  case 'policy':return {maxAgentsPerInstall:3,maxCallsPerAgent:20,maxBenchmarkCases:4,allowWorkflowInstall:false,allowedModels:model?[model]:[]}
  case 'brand':return {displayName:'NEXUS ΩMEGA',accent:'cyan'}
  default:return {}
 }
}
export function OmegaCenter({access,relatedModules}:{access:Access;relatedModules?:Record<string,{label:string;open:()=>void}>}){
 const [workspaceView,setWorkspaceView]=useState<'centers'|'computation'|'artifacts'>('centers')
 const [group,setGroup]=useState(0),[kind,setKind]=useState('twin'),[name,setName]=useState('Enterprise twin')
 const [data,setData]=useState<any>(null),[input,setInput]=useState('{}'),[detail,setDetail]=useState<any>(null)
 const [message,setMessage]=useState(''),[busy,setBusy]=useState(false),[source,setSource]=useState(''),[dataset,setDataset]=useState(''),[benchmark,setBenchmark]=useState(''),[compare,setCompare]=useState('')
 const [result,setResult]=useState<any>(null),[previous,setPrevious]=useState(''),[delegateAgent,setDelegateAgent]=useState(''),[delegateObjective,setDelegateObjective]=useState('')
 const model=data?.models?.[0]?.model||''
 const brandDraft=kind==='brand'?(()=>{try{return JSON.parse(input)}catch{return {displayName:'',accent:'cyan'}}})():null
 const visible=useMemo(()=>data?.artifacts?.filter((r:any)=>(groups[group].kinds as readonly string[]).includes(r.kind))||[],[data,group])
 async function load(){const value=await productionRequest(access,'/api/omega');setData(value)}
 useEffect(()=>{setWorkspaceView('centers');setData(null);setDetail(null);setResult(null);setMessage('');setPrevious('');setSource('');setDataset('');setBenchmark('');setCompare('');void load().catch(e=>setMessage(e.message))},[access.office,access.user.id])
 function choose(k:string){setKind(k);setName(names[k]);setInput(JSON.stringify(template(k,model),null,2));setPrevious('')}
 async function action(body:object,show=true){setBusy(true);setMessage('');try{const value=await productionRequest(access,'/api/omega',body);if(show)setResult(value);await load();return value}catch(e){setMessage((e as Error).message);return null}finally{setBusy(false)}}
 async function open(id:string){setResult(null);setBenchmark('');const value=await action({op:'get',id},false);if(value)setDetail(value)}
 async function change(op:string,extra:object={}){if(!detail)return;const value=await action({op,id:detail.id,...extra});if(value){const current=await productionRequest(access,'/api/omega',{op:'get',id:detail.id});setDetail(current)}}
 const benchmarkOptions=(data?.benchmarks||[]).filter((b:any)=>b.model_id===detail?.id&&b.state==='completed')
 const canInstall=detail?.status==='published'&&['workflow','genesis','agent-package'].includes(detail.kind)
 return <section className="ncc-panel omega-center" data-accent={data?.brand?.accent||"cyan"}>
  <div className="ncc-panel-head"><div><span>GOVERNED LOCAL INTELLIGENCE</span><h2>{data?.brand?.displayName||"OMEGA Command Center"}</h2></div><button className="ncc-ghost" disabled={busy} onClick={()=>void load().catch(e=>setMessage(e.message))}>Refresh</button></div>
  <nav className="omega-view-tabs" aria-label="Intelligence workspace views">{([['centers','Intelligence centers'],['computation','Cognitive engine'],['artifacts','Artifacts & governance']] as const).map(([key,label])=><button key={key} type="button" aria-pressed={workspaceView===key} onClick={()=>setWorkspaceView(key)}>{label}</button>)}</nav>
  <div hidden={workspaceView!=='computation'}><ComputationCenter key={access.office+':'+access.user.id} access={access}/></div><div hidden={workspaceView!=='centers'}><SingularityCenter key={access.office+':'+access.user.id} access={access} artifacts={data?.artifacts||[]} refresh={load} agents={data?.agents||[]} relatedModules={relatedModules} onBranding={()=>{setWorkspaceView('artifacts');setGroup(3);choose('brand');setDetail(null);setResult(null);requestAnimationFrame(()=>document.getElementById('omega-artifact-editor')?.scrollIntoView?.({block:'start'}))}}/></div><div hidden={workspaceView!=='artifacts'}><p>Capture real tenant evidence, run bounded analysis, and approve versioned configurations. External integrations remain managed through the existing V3 workspaces.</p>
  <nav aria-label="OMEGA domains" className="omega-domains">{groups.map((g,i)=><button key={g.name} aria-pressed={i===group} className={i===group?'ncc-primary':'ncc-ghost'} onClick={()=>{setGroup(i);choose(g.kinds[0]);setDetail(null);setResult(null)}}>{g.name}</button>)}</nav>
  {message&&<p role="alert" className="ncc-error">{message}</p>}
  <div className="omega-grid">
   <div className="omega-column">
    <h3 id="omega-artifact-editor">New versioned artifact</h3>
    <form className="ncc-learning-form" onSubmit={e=>{e.preventDefault();try{const parsed=JSON.parse(input);void action({op:'create',name,document:{kind,input:parsed},...(previous?{previous}:{})})}catch{setMessage('Input must be valid JSON.')}}}>
     <label>Capability<select value={kind} onChange={e=>choose(e.target.value)}>{groups[group].kinds.map(k=><option value={k} key={k}>{names[k]}</option>)}</select></label>
     <label>Artifact name<input required maxLength={120} value={name} onChange={e=>setName(e.target.value)}/></label>
     {kind==='brand'&&<p>Choose an approved accent (cyan, violet, emerald, amber) and a workspace display name. Publish after review to apply in this workspace. Revoking the newest published appearance restores the default.</p>}
     {kind==='brand'&&<div className="omega-brand-form"><label>Workspace display name<input required maxLength={80} value={brandDraft?.displayName||''} onChange={e=>setInput(JSON.stringify({...brandDraft,displayName:e.target.value},null,2))}/></label><label>Accent<select value={brandDraft?.accent||'cyan'} onChange={e=>setInput(JSON.stringify({...brandDraft,accent:e.target.value},null,2))}>{['cyan','violet','emerald','amber'].map(c=><option key={c} value={c}>{c}</option>)}</select></label><div className="omega-brand-preview" data-accent={brandDraft?.accent||'cyan'}><span>Appearance preview</span><h3>{brandDraft?.displayName||'Workspace'}</h3></div></div>}
     {kind!=='twin'&&kind!=='brand'&&<><label>Configuration (JSON)<textarea className="omega-editor" required rows={12} maxLength={60000} value={input} onChange={e=>setInput(e.target.value)} spellCheck={false}/></label><button type="button" className="ncc-ghost" onClick={()=>setInput(JSON.stringify(template(kind,model),null,2))}>Load editable example</button><small>Sample values are illustrative. Supply actual inputs and evidence before relying on results.</small></>}
     {['genesis','agent-package','model-card'].includes(kind)&&<p>Configured zero-rate Ollama models: {data?.models?.map((m:any)=>m.model).join(', ')||'None — configure a local model first.'}</p>}
     {kind==='workflow'&&<small>Syntax: WHEN manual, booking.created, or booking.cancelled THEN review or snapshot, followed by a quoted title.</small>}
     {previous&&<p>New version of {previous}</p>}
     <button className="ncc-primary" disabled={busy||!name.trim()}> {kind==='twin'?'Capture real tenant snapshot':'Validate and save'}</button>
    </form>
    <h3>Versioned artifacts</h3>
    <div className="omega-artifacts">{visible.map((a:any)=><button className="ncc-ghost omega-artifact" key={a.id} onClick={()=>void open(a.id)} disabled={busy}><span>{a.name}</span><small>{names[a.kind]} · v{a.revision} · {a.status}</small></button>)}{!visible.length&&<p>No artifacts in this domain.</p>}</div>
   </div>
   <div className="omega-column">
    <h3>Review and results</h3>
    {detail?<><div className="ncc-panel-head"><h4>{detail.name} · v{detail.revision}</h4><span>{detail.status}</span></div>
     <div className="omega-actions">
     {detail.status==='draft'&&<button disabled={busy} onClick={()=>void change('review')}>Review exact version</button>}
     {detail.status==='reviewed'&&detail.kind!=='model-card'&&<button disabled={busy} onClick={()=>void change('publish')}>Publish version</button>}
     {detail.kind==='model-card'&&detail.status==='reviewed'&&<label>Passing benchmark<select value={benchmark} onChange={e=>setBenchmark(e.target.value)}><option value="">Select completed run</option>{benchmarkOptions.map((b:any)=><option key={b.id} value={b.id}>{b.id}</option>)}</select><button disabled={busy||!benchmark} onClick={()=>void change('publish',{benchmarkId:benchmark})}>Publish evaluated model card</button></label>}
     {canInstall&&<button disabled={busy} onClick={()=>void change('install')}>Install disabled V3 drafts</button>}
     {detail.status!=='revoked'&&detail.kind!=='policy'&&<button disabled={busy} onClick={()=>{if(window.confirm('Revoke future OMEGA use of this version? Installed V3 drafts are managed separately.'))void change('revoke')}}>Revoke version</button>}
     {detail.status!=='revoked'&&<button disabled={busy} onClick={()=>{setKind(detail.kind);setName(detail.name);setPrevious(detail.id);setInput(JSON.stringify(detail.document.input,null,2))}}>Edit as new version</button>}
     </div>
     <pre className="omega-json">{JSON.stringify(detail.document,null,2)}</pre>
     {['recorded','published'].includes(detail.status)&&['twin','forecast','scenario','schedule','decision','research'].includes(detail.kind)&&<div className="omega-benchmark"><h3>Delegate evidence review</h3><p>The selected enabled agent uses its existing grants and budgets. This does not activate tools or external writes.</p><label>Enabled agent<select value={delegateAgent} onChange={e=>setDelegateAgent(e.target.value)}><option value="">Select agent</option>{(data?.agents||[]).map((a:any)=><option value={a.id} key={a.id}>{a.name}</option>)}</select></label><label>Review objective<input maxLength={500} value={delegateObjective} onChange={e=>setDelegateObjective(e.target.value)}/></label><button disabled={busy||!delegateAgent||delegateObjective.trim().length<3} onClick={()=>void action({op:'delegate',id:detail.id,agentId:delegateAgent,requestId:crypto.randomUUID(),objective:delegateObjective})}>Submit authorized agent run</button></div>}

     {detail.kind==='twin'&&<div><label>Compare with snapshot<select value={compare} onChange={e=>setCompare(e.target.value)}><option value="">Select snapshot</option>{(data?.artifacts||[]).filter((r:any)=>r.kind==='twin'&&r.id!==detail.id).map((r:any)=><option value={r.id} key={r.id}>{r.name} · v{r.revision}</option>)}</select></label><button disabled={busy||!compare} onClick={()=>void action({op:'compare',first:compare,second:detail.id})}>Compute metric differences</button></div>}
    </>:<p>Select a saved artifact to inspect the exact inputs, output and lifecycle.</p>}
    {group===2&&<div className="omega-benchmark">
     <h3>Local inference benchmark</h3><p>Runs the reviewed model card against a published text dataset. No external provider, training or tool execution.</p>
     <label>Model card<select value={source} onChange={e=>setSource(e.target.value)}><option value="">Select reviewed model</option>{(data?.artifacts||[]).filter((r:any)=>r.kind==='model-card'&&['reviewed','published'].includes(r.status)).map((r:any)=><option value={r.id} key={r.id}>{r.name}</option>)}</select></label>
     <label>Dataset<select value={dataset} onChange={e=>setDataset(e.target.value)}><option value="">Select published dataset</option>{(data?.artifacts||[]).filter((r:any)=>r.kind==='dataset'&&r.status==='published').map((r:any)=><option value={r.id} key={r.id}>{r.name}</option>)}</select></label>
     <button disabled={busy||!source||!dataset} onClick={()=>void action({op:'benchmark',id:crypto.randomUUID(),modelId:source,datasetId:dataset})}>Run bounded evaluation</button>
     {(data?.benchmarks||[]).map((r:any)=><button className="ncc-ghost omega-artifact" key={r.id} disabled={busy} onClick={()=>void action({op:'benchmarkGet',id:r.id})}>{r.state} · {new Date(Number(r.created_at)).toLocaleString()}</button>)}
    </div>}
    {group===3&&<><h3>Effective OMEGA restrictions</h3><pre className="omega-json">{JSON.stringify(data?.policy||{},null,2)}</pre><p>These restrictions supplement, not replace, V3 budgets and authorization. Publishing a newer reviewed policy changes the effective restrictions.</p></>}
    {result&&<div aria-live="polite"><h3>Operation result</h3><pre className="omega-json">{JSON.stringify(result,null,2)}</pre></div>}
   </div>
  </div></div>
 </section>
}
