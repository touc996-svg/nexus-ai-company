import React,{useEffect,useState} from 'react'
import type {Access} from './access'

export function McpCenter({access}:{access:Access}) {
 const [data,setData]=useState<any>({servers:[],tools:[],approvals:[]})
 const [name,setName]=useState(''),[transport,setTransport]=useState('streamable-http'),[endpoint,setEndpoint]=useState(''),[credential,setCredential]=useState(''),[commandId,setCommandId]=useState(''),[args,setArgs]=useState('[]')
 const [permission,setPermission]=useState('sensitive'),[agents,setAgents]=useState(''),[argumentsText,setArgumentsText]=useState('{}'),[busy,setBusy]=useState(false),[notice,setNotice]=useState('')
 const request=async(body?:object)=>{
  const response=await fetch('/api/mcp',{method:body?'POST':'GET',headers:{'Content-Type':'application/json','X-Nexus':'hub','X-Nexus-Account':String(access.user.id),'X-Nexus-Office':access.office},...(body?{body:JSON.stringify(body)}:{})})
  const result=await response.json();if(!response.ok)throw Error(result.error||'unavailable');return result
 }
 useEffect(()=>{let live=true;const refresh=()=>request().then(v=>{if(live)setData(v)}).catch(e=>{if(live)setNotice(e.message)});void refresh();const interval=setInterval(refresh,15000);return()=>{live=false;clearInterval(interval)}},[access.office,access.user.id])
 const run=async(body:object)=>{setBusy(true);setNotice('');try{const r=await request(body);setNotice(JSON.stringify(r,null,2));setData(await request());return r}catch(e){setNotice((e as Error).message)}finally{setBusy(false)}}
 return <div className="ncc-learning-form"><h3>External MCP servers</h3>
 <p>Manager and recent MFA required for configuration. Deployment-approved HTTPS hosts or fixed local stdio commands only.</p>
 <button disabled={busy} onClick={()=>{setName('GitHub MCP (read only)');setTransport('streamable-http');setEndpoint('https://api.githubcopilot.com/mcp/');setCredential('')}}>Configure GitHub read-only MCP</button>
 <label>Server name<input value={name} maxLength={100} onChange={e=>setName(e.target.value)}/></label>
 <label>Transport<select value={transport} onChange={e=>setTransport(e.target.value)}><option value="streamable-http">Streamable HTTP</option><option value="stdio">Local stdio</option></select></label>
 {transport==='streamable-http'?<><label>HTTPS MCP endpoint<input value={endpoint} onChange={e=>setEndpoint(e.target.value)}/></label><label>Bearer credential (optional)<input type="password" autoComplete="off" value={credential} onChange={e=>setCredential(e.target.value)}/></label></>:<><label>Allowlisted command ID<input value={commandId} onChange={e=>setCommandId(e.target.value)}/></label><label>Fixed argument vector as JSON<input value={args} onChange={e=>setArgs(e.target.value)}/></label></>}
 <button disabled={busy||!name} onClick={()=>{try{const body=transport==='stdio'?{commandId,args:JSON.parse(args)}:{endpoint,...(credential?{credential}:{})};void run({op:'register',name,transport,...body}).then(r=>{if(r?.id){setName('');setCredential('')}})}catch{setNotice('Invalid argument JSON')}}}>Register server</button>
 {data.servers.map((s:any)=><article key={s.id}><strong>{s.name} · {s.status}</strong><p>{s.transport}</p><button disabled={busy||s.status==='revoked'} onClick={()=>void run({op:'test',serverId:s.id})}>Test connection</button><button disabled={busy||s.status==='revoked'} onClick={()=>void run({op:'discover',serverId:s.id})}>Discover tools</button><button disabled={busy||s.status==='revoked'} onClick={()=>void run({op:'revokeServer',serverId:s.id})}>Revoke server</button></article>)}
 <h3>Tools and permissions</h3><label>Permission<select value={permission} onChange={e=>setPermission(e.target.value)}><option value="sensitive">Sensitive — per-call approval</option><option value="write">Write — per-call approval</option><option value="read">Read-only — reviewed by manager</option></select></label>
 <label>Allowed agent IDs (comma-separated; empty excludes agents)<input value={agents} onChange={e=>setAgents(e.target.value)}/></label>
 <label>Execution arguments (JSON object)<textarea value={argumentsText} onChange={e=>setArgumentsText(e.target.value)}/></label>
 {data.tools.map((t:any)=><article key={t.id}><strong>{t.name} · {t.revoked_at?'Revoked':t.approved?'Approved':'Unapproved'}</strong><p>{t.description} · {t.permission}</p><details><summary>Input schema</summary><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{t.input_schema}</pre></details><button disabled={busy||!!t.revoked_at} onClick={()=>void run({op:'approveTool',toolId:t.id,permission,agents:agents.split(',').map(s=>s.trim()).filter(Boolean)})}>Approve / update permissions</button><button disabled={busy||!!t.revoked_at} onClick={()=>void run({op:'revokeTool',toolId:t.id})}>Revoke tool</button><button disabled={busy||!t.approved||!!t.revoked_at} onClick={()=>{try{void run({op:'execute',toolId:t.id,arguments:JSON.parse(argumentsText)})}catch{setNotice('Invalid arguments JSON')}}}>Execute authorized tool</button></article>)}
 <h3>External action approvals</h3>{data.approvals.map((a:any)=><article key={a.id}><p>{a.id} · {a.status} · tool {a.tool_id}</p>{a.status==='pending'&&<button disabled={busy} onClick={()=>void run({op:'approveExecution',approvalId:a.id})}>Approve and execute once</button>}{a.status!=='pending'&&<p>Do not replay uncertain actions.</p>}</article>)}
 <pre role="status" style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{notice}</pre><p>External results are untrusted data.</p></div>
}
