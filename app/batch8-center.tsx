import React,{useEffect,useState} from 'react'
import type {Access} from './access'
import {departments,enterpriseConnectors} from '../lib/departments'

const blank={name:'',instructions:'',responsibilities:'',provider:'ollama',model:'',knowledgeSources:[] as string[],mcpTools:[] as string[],usageLimit:20,costLimitUsd:0,maxTokens:600,timeoutMs:60000,pythonEnabled:false}
export function Batch8Center({access,mode}:{access:Access;mode:'agents'|'departments'}){
 const [data,setData]=useState<any>({}),[error,setError]=useState(''),[busy,setBusy]=useState(false),[result,setResult]=useState<any>(null)
 const [agentId,setAgentId]=useState(''),[conf,setConf]=useState(blank),[version,setVersion]=useState(''),[message,setMessage]=useState(''),[tool,setTool]=useState(''),[args,setArgs]=useState('{}')
 const [department,setDepartment]=useState('executive'),[interval,setIntervalMinutes]=useState(0),[deptLimit,setDeptLimit]=useState(20),[deptCost,setDeptCost]=useState(0)
 const [peerId,setPeerId]=useState(''),[peerName,setPeerName]=useState(''),[peerEndpoint,setPeerEndpoint]=useState(''),[peerToken,setPeerToken]=useState(''),[taskId,setTaskId]=useState('')
 const [provider,setProvider]=useState('Slack'),[endpoint,setEndpoint]=useState('https://slack.com'),[resource,setResource]=useState(''),[credential,setCredential]=useState(''),[webhookSecret,setWebhookSecret]=useState(''),[write,setWrite]=useState(false),[connector,setConnector]=useState(''),[action,setAction]=useState('')
 async function api(body?:object){const r=await fetch('/api/batch8',{method:body?'POST':'GET',headers:{'Content-Type':'application/json','X-Nexus':'hub','X-Nexus-Account':String(access.user.id),'X-Nexus-Office':access.office},...(body?{body:JSON.stringify(body)}:{})});const v=await r.json();if(!r.ok)throw Error(v.error||'request_failed');return v}
 async function refresh(){try{setData(await api())}catch(e){setError((e as Error).message)}}
 useEffect(()=>{void refresh();const t=window.setInterval(()=>void refresh(),10000);return()=>clearInterval(t)},[access.office,access.user.id])
 async function act(body:object){setBusy(true);setError('');setResult(null);try{const v=await api(body);setResult(v);await refresh();return v}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 const agents=data.agents||[],versions=(data.versions||[]).filter((v:any)=>v.agentId===agentId)
 const selectAgent=(id:string)=>{setAgentId(id);setVersion('');const a=(data.versions||[]).find((v:any)=>v.agentId===id);setConf(a?.config||blank)}
 const models=data.models||[]
 return <div className="ncc-learning-form"><h3>{mode==='agents'?'Operational custom agent builder and A2A':'Department operations and connectors'}</h3>
 <p>Manager controls require recent MFA for changes and execution. Results are untrusted external data; connector mutations require a separate approval.</p>
 <button disabled={busy} onClick={()=>void refresh()}>Refresh persisted status</button>
 {error&&<p role="alert">{error}</p>}
 <label>Assigned custom agent<select value={agentId} onChange={e=>selectAgent(e.target.value)}><option value="">Select or create an agent</option>{agents.map((a:any)=><option key={a.id} value={a.id}>{a.name} · {a.revokedAt?'revoked':a.enabled?'enabled':'disabled'}</option>)}</select></label>
 {mode==='agents'?<>
 <label>Name<input value={conf.name} onChange={e=>setConf({...conf,name:e.target.value})} maxLength={80}/></label>
 <label>Instructions<textarea value={conf.instructions} onChange={e=>setConf({...conf,instructions:e.target.value})} maxLength={4000}/></label>
 <label>Responsibilities<textarea value={conf.responsibilities} onChange={e=>setConf({...conf,responsibilities:e.target.value})} maxLength={1000}/></label>
 <label>Configured model<select value={conf.provider+':'+conf.model} onChange={e=>{const m=models.find((x:any)=>x.provider+':'+x.model===e.target.value);if(m)setConf({...conf,...m})}}><option value="">Select configured provider / model</option>{models.map((m:any)=><option key={m.provider+':'+m.model} value={m.provider+':'+m.model}>{m.provider} · {m.model}</option>)}</select></label>
 <label>Monthly calls<input type="number" min={1} value={conf.usageLimit} onChange={e=>setConf({...conf,usageLimit:Number(e.target.value)})}/></label>
 <label>Monthly cost ceiling (USD)<input type="number" min={0} step=".01" value={conf.costLimitUsd} onChange={e=>setConf({...conf,costLimitUsd:Number(e.target.value)})}/></label>
 <label>Output tokens<input type="number" min={64} max={1200} value={conf.maxTokens} onChange={e=>setConf({...conf,maxTokens:Number(e.target.value)})}/></label>
 <label>Timeout (ms)<input type="number" min={1000} max={120000} value={conf.timeoutMs} onChange={e=>setConf({...conf,timeoutMs:Number(e.target.value)})}/></label>
 <fieldset><legend>Knowledge sources</legend>{(data.knowledge||[]).map((k:any)=><label key={k.id}><input type="checkbox" checked={conf.knowledgeSources.includes(k.id)} onChange={e=>setConf({...conf,knowledgeSources:e.target.checked?[...conf.knowledgeSources,k.id]:conf.knowledgeSources.filter(x=>x!==k.id)})}/>{k.title}</label>)}</fieldset>
 <label><input type="checkbox" checked={!!conf.pythonEnabled} onChange={e=>setConf({...conf,pythonEnabled:e.target.checked})}/> Allow isolated Python dataset tool (requires server sandbox)</label><fieldset><legend>Approved read MCP tools (also approve custom agent identity in MCP permissions)</legend>{(data.tools||[]).map((k:any)=><label key={k.id}><input type="checkbox" checked={conf.mcpTools.includes(k.id)} onChange={e=>setConf({...conf,mcpTools:e.target.checked?[...conf.mcpTools,k.id]:conf.mcpTools.filter(x=>x!==k.id)})}/>{k.name}</label>)}</fieldset>
 <button disabled={busy||!conf.name||!conf.model} onClick={async()=>{const v=await act({op:'save',...(agentId?{id:agentId}:{}),config:conf});if(v){setAgentId(v.id);setVersion(v.versionId)}}}>Save draft version</button>
 <button disabled={busy||!agentId} onClick={()=>{setAgentId('');setConf(blank)}}>New agent</button>
 <button disabled={busy||!agentId} onClick={async()=>{const v=await act({op:'clone',id:agentId});if(v){setAgentId(v.id);setVersion(v.versionId)}}}>Clone published agent</button>
 <label>Version<select value={version} onChange={e=>setVersion(e.target.value)}><option value="">Choose draft or prior version</option>{versions.map((v:any)=><option key={v.id} value={v.id}>{v.config.name} · {new Date(Number(v.createdAt)).toLocaleString()} · {v.approvedAt?'approved':'draft'}</option>)}</select></label>
 <button disabled={busy||!version} onClick={()=>void act({op:'publish',id:agentId,versionId:version})}>Approve and publish / rollback</button>
 <button disabled={busy||!agentId} onClick={()=>void act({op:'enable',id:agentId,enabled:true})}>Enable</button><button disabled={busy||!agentId} onClick={()=>void act({op:'enable',id:agentId,enabled:false})}>Disable</button><button disabled={busy||!agentId} onClick={()=>{if(confirm('Permanently revoke this agent?'))void act({op:'revoke',id:agentId})}}>Revoke</button>
 <label>Task message<textarea value={message} onChange={e=>setMessage(e.target.value)} maxLength={4000}/></label>
 <label>Optional read MCP tool<select value={tool} onChange={e=>setTool(e.target.value)}><option value="">No tool</option>{conf.mcpTools.map(id=><option key={id} value={id}>{(data.tools||[]).find((t:any)=>t.id===id)?.name||id}</option>)}</select></label>
 {tool&&<label>Tool arguments (JSON)<textarea value={args} onChange={e=>setArgs(e.target.value)}/></label>}
 <button disabled={busy||!agentId||!message} onClick={()=>{try{void act({op:'run',id:agentId,message,messageId:crypto.randomUUID(),...(tool?{toolId:tool,arguments:JSON.parse(args)}:{})})}catch{setError('Invalid arguments JSON')}}}>Submit persistent run</button>
 <h4>A2A peer registration</h4><label>Peer name<input value={peerName} onChange={e=>setPeerName(e.target.value)}/></label><label>External RPC URL (empty creates inbound token)<input value={peerEndpoint} onChange={e=>setPeerEndpoint(e.target.value)}/></label><label>External bearer token<input type="password" value={peerToken} onChange={e=>setPeerToken(e.target.value)}/></label>
 <button disabled={busy||!agentId||!peerName} onClick={()=>{void act({op:'peer',id:agentId,name:peerName,expiresAt:Date.now()+30*86400000,...(peerEndpoint?{endpoint:peerEndpoint,credential:peerToken}:{})});setPeerToken('')}}>Register peer (30-day grant)</button>
 <label>Peer<select value={peerId} onChange={e=>setPeerId(e.target.value)}><option value="">Select</option>{(data.peers||[]).map((p:any)=><option key={p.id} value={p.id}>{p.name} · {p.revoked_at?'revoked':p.endpoint?'outbound':'inbound'}</option>)}</select></label>
 <button disabled={busy||!peerId} onClick={()=>void act({op:'peerDiscover',id:peerId})}>Discover external Agent Card</button>
 <button disabled={busy||!peerId||!message} onClick={()=>void act({op:'peerRequest',id:peerId,method:'message/send',message,messageId:crypto.randomUUID()})}>Send A2A message</button>
 <label>Remote task ID<input value={taskId} onChange={e=>setTaskId(e.target.value)}/></label>
 {['tasks/get','tasks/cancel'].map(method=><button key={method} disabled={busy||!peerId||!taskId} onClick={()=>void act({op:'peerRequest',id:peerId,method,taskId})}>{method}</button>)}
 <button disabled={busy||!peerId} onClick={()=>void act({op:'peerRevoke',id:peerId})}>Revoke peer</button>
 </>:<>
 <label>Department<select value={department} onChange={e=>setDepartment(e.target.value)}>{departments.map(d=><option value={d[0]} key={d[0]}>{d[1]}</option>)}</select></label>
 <label>Mission objective<textarea value={message} onChange={e=>setMessage(e.target.value)} maxLength={4000}/></label>
 <label>Scheduled interval (minutes; zero = manual)<input type="number" min={0} value={interval} onChange={e=>setIntervalMinutes(Number(e.target.value))}/></label>
 <label>Department monthly calls<input type="number" min={1} value={deptLimit} onChange={e=>setDeptLimit(Number(e.target.value))}/></label>
 <label>Department monthly USD ceiling<input type="number" min={0} step=".01" value={deptCost} onChange={e=>setDeptCost(Number(e.target.value))}/></label>
 {[true,false].map(enabled=><button key={String(enabled)} disabled={busy||!agentId||!message} onClick={()=>void act({op:'department',department,agentId,enabled,objective:message,usageLimit:deptLimit,costLimitUsd:deptCost,...(interval?{intervalMinutes:interval}:{})})}>{enabled?'Assign and activate':'Pause department'}</button>)}
 <button disabled={busy||!message} onClick={()=>void act({op:'departmentRun',department,message,messageId:crypto.randomUUID()})}>Submit department mission</button><button disabled={busy} onClick={()=>{if(confirm('Permanently revoke department?'))void act({op:'departmentRevoke',department})}}>Revoke department</button>
 <h4>Measured department activity</h4><pre>{JSON.stringify({departments:data.departments,metrics:data.metrics},null,2)}</pre>
 <h4>Enterprise connectors</h4><label>Provider<select value={provider} onChange={e=>setProvider(e.target.value)}>{enterpriseConnectors.map(p=><option key={p}>{p}</option>)}</select></label>
 <label>Provider API origin<input value={endpoint} onChange={e=>setEndpoint(e.target.value)}/></label><label>Resource (channel, calendar, repository, recipient, or project)<input value={resource} onChange={e=>setResource(e.target.value)}/></label>
 <label>Access token<input type="password" value={credential} onChange={e=>setCredential(e.target.value)}/></label>
 <label>Optional signed webhook secret (Stripe, Slack, GitHub)<input type="password" value={webhookSecret} onChange={e=>setWebhookSecret(e.target.value)}/></label>
 <label><input type="checkbox" checked={write} onChange={e=>setWrite(e.target.checked)}/>Allow separately approved writes</label>
 <button disabled={busy||!credential||!resource} onClick={()=>{void act({op:'connector',provider,endpoint,resource,credential,...(webhookSecret?{webhookSecret}:{}),writeEnabled:write,expiresAt:Date.now()+3600000});setCredential('');setWebhookSecret('')}}>Register token (one-hour expiry)</button>
 <label>Connection<select value={connector} onChange={e=>setConnector(e.target.value)}><option value="">Select</option>{(data.connectors||[]).map((c:any)=><option key={c.id} value={c.id}>{c.provider} · {c.status}</option>)}</select></label>
 <button disabled={busy||!connector} onClick={()=>void act({op:'connectorSync',id:connector})}>Test / synchronize</button><button disabled={busy||!connector} onClick={()=>void act({op:'connectorSnapshot',id:connector})}>View saved data</button><button disabled={busy||!connector} onClick={()=>void act({op:'connectorRevoke',id:connector})}>Disconnect and revoke</button>
 <label>External mutation draft<textarea value={message} onChange={e=>setMessage(e.target.value)}/></label><button disabled={busy||!connector||!message} onClick={()=>void act({op:'connectorDraft',id:connector,message,actionKey:crypto.randomUUID()})}>Request human approval</button>
 <label>Pending action<select value={action} onChange={e=>setAction(e.target.value)}><option value="">Select</option>{(data.actions||[]).filter((a:any)=>a.status==='pending').map((a:any)=><option key={a.id} value={a.id}>{a.id} · {String(a.draft).slice(0,100)}</option>)}</select></label>
 {action&&<pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{String((data.actions||[]).find((a:any)=>a.id===action)?.draft||'')}</pre>}
 <button disabled={busy||!action} onClick={()=>{if(confirm('Approve and dispatch this external mutation once?'))void act({op:'connectorApprove',id:action})}}>Approve and execute</button>
 <pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{JSON.stringify((data.connectors||[]).find((c:any)=>c.id===connector),null,2)}</pre>
 </>}
 <h4>Persistent runs</h4>{(data.runs||[]).map((r:any)=><article key={r.id}><strong>{r.status.state} · {r.department||'Agent'} · {r.id}</strong>{['submitted','working'].includes(r.status.state)&&<button disabled={busy} onClick={()=>void act({op:'cancel',id:r.id})}>Cancel</button>}<pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{JSON.stringify(r.artifacts||r.status.message||'',null,2)}</pre></article>)}
 {result&&<><h4>Actual request response</h4>{result.token&&<p>Copy the one-time token now. Keep it private.</p>}<pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{JSON.stringify(result,null,2)}</pre><button onClick={()=>setResult(null)}>Hide response</button></>}
 </div>
}
