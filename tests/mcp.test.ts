import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {randomBytes,randomUUID} from 'node:crypto'
import {discoverMcp,invokeMcp,validSchema,resolveMcpEndpoint,allowedCommand} from '../backend/mcp-transport.ts'
import {openStore,scope} from '../backend/db.ts'
import {vault} from '../backend/security.ts'
import {issue} from '../backend/accounts.ts'
import {grantMissionExecution} from '../backend/agent-authorization.ts'
import {createMcpService,executeAgentMcpTool} from '../backend/mcp.ts'
const schema={type:'object',properties:{query:{type:'string',maxLength:30}},required:['query'],additionalProperties:false}
const output={type:'object',properties:{value:{type:'string'}},required:['value']}
async function fixture(){
 let calls=0;const methods:string[]=[]
 const server=createServer(async(req,res)=>{
  let body='';for await(const chunk of req)body+=chunk
  const rpc=JSON.parse(body);methods.push(rpc.method)
  if(rpc.method==='notifications/initialized'){res.writeHead(202);res.end();return}
  if(rpc.method!=='initialize')assert.equal(req.headers['mcp-session-id'],'fixture')
  res.setHeader('content-type','application/json');res.setHeader('mcp-session-id','fixture')
  const result=rpc.method==='initialize'?{protocolVersion:'2025-11-25',capabilities:{tools:{}},serverInfo:{name:'fixture',version:'1'}}:rpc.method==='tools/list'?{tools:[{name:'search',inputSchema:schema,outputSchema:output}]}:(calls++,{content:[{type:'text',text:'result'}],structuredContent:{value:'result'}})
  res.end(JSON.stringify({jsonrpc:'2.0',id:rpc.id,result}))
 })
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r))
 const address=server.address();assert.ok(address&&typeof address!=='string')
 process.env.NEXUS_MCP_ALLOWED_HOSTS='127.0.0.1'
 return {endpoint:'http://127.0.0.1:'+address.port+'/mcp',methods,calls:()=>calls,close:async()=>{server.close();server.closeAllConnections()}}
}
test('MCP real HTTP initialize, discovery and tool call with validated output',async()=>{
 const f=await fixture()
 try{const cfg={transport:'streamable-http' as const,endpoint:f.endpoint};const tools=await discoverMcp(cfg);assert.equal(tools[0].name,'search');assert.deepEqual(f.methods,['initialize','notifications/initialized','tools/list']);const result=await invokeMcp(cfg,'search',{query:'hello'},output);assert.equal(result.result.structuredContent.value,'result');assert.equal(result.untrusted,true);assert.equal(f.calls(),1)}
 finally{await f.close()}
})
test('MCP validation and SSRF restrictions',async()=>{
 assert.equal(validSchema(schema,{query:'test'}),true);assert.equal(validSchema(schema,{query:42}),false);assert.equal(validSchema(schema,{query:'test',other:true}),false)
 process.env.NEXUS_MCP_ALLOWED_HOSTS='10.0.0.1';await assert.rejects(resolveMcpEndpoint('https://10.0.0.1/mcp'),/mcp_ssrf_blocked/)
 await assert.rejects(resolveMcpEndpoint('https://example.com/mcp'),/mcp_endpoint_not_approved/)
})
test('GitHub MCP routing annotations preserve strict input validation',()=>{
 const github={type:'object',properties:{owner:{type:'string','x-mcp-header':'owner'},repo:{type:'string','x-mcp-header':'repo'},sha:{type:'string'},detail:{type:'string',enum:['none','stats','full_patch']}},required:['owner','repo','sha'],additionalProperties:false}
 const args={owner:'touc996-svg',repo:'nexus-ai-company',sha:'omega-enterprise-release',detail:'none'}
 assert.equal(validSchema(github,args),true)
 assert.equal(validSchema(github,{...args,owner:42}),false)
 assert.equal(validSchema(github,{owner:args.owner,repo:args.repo}),false)
 assert.equal(validSchema(github,{...args,detail:'invalid'}),false)
 assert.equal(validSchema(github,{...args,unexpected:true}),false)
 assert.equal(validSchema({...github,properties:{...github.properties,owner:{type:'string','x-mcp-header':'owner\r\nAuthorization'}}},args),false)
 assert.equal(validSchema({...github,properties:{...github.properties,owner:{type:'string','x-mcp-header':true}}},args),false)
 assert.equal(validSchema({...github,properties:{...github.properties,owner:{type:'string',pattern:'^other$'}}},args),false)
})
test('MCP stdio real protocol and fixed command vector',async()=>{
 const script="const r=require('node:readline').createInterface({input:process.stdin});r.on('line',l=>{const q=JSON.parse(l);if(!q.id)return;const result=q.method==='initialize'?{protocolVersion:'2025-11-25',capabilities:{tools:{}}}:{tools:[{name:'read',inputSchema:{type:'object',properties:{}}}]};console.log(JSON.stringify({jsonrpc:'2.0',id:q.id,result}))})"
 process.env.NEXUS_MCP_STDIO_ALLOWLIST=JSON.stringify({fixture:{command:process.execPath,args:['-e',script]}})
 assert.throws(()=>allowedCommand('fixture',['-e','different']),/mcp_stdio_command_not_allowed/)
 const tools=await discoverMcp({transport:'stdio',command_id:'fixture',args:JSON.stringify(['-e',script])});assert.equal(tools[0].name,'read')
})
test('MCP cancellation and timeout',async()=>{
 const s=createServer(()=>{});await new Promise<void>(r=>s.listen(0,'127.0.0.1',r));const a=s.address();assert.ok(a&&typeof a!=='string')
 process.env.NEXUS_MCP_ALLOWED_HOSTS='127.0.0.1';process.env.NEXUS_MCP_TIMEOUT_MS='100'
 const cfg={transport:'streamable-http' as const,endpoint:'http://127.0.0.1:'+a.port+'/mcp'}
 try{await assert.rejects(discoverMcp(cfg),/mcp_timeout/);const c=new AbortController();c.abort();await assert.rejects(discoverMcp(cfg,c.signal),/mcp_cancelled/)}finally{delete process.env.NEXUS_MCP_TIMEOUT_MS;s.close();s.closeAllConnections()}
})
test('MCP tenant access, revocation, MFA and first-call agent usage',async()=>{
 const db=await openStore(undefined,':memory:'),box=vault(randomBytes(32)),f=await fixture(),now=Date.now()
 try{
  const create=async(role:string,office:string)=>{
   const [p]=await db.tx(q=>q("INSERT INTO people(login,display_box,password_hash) VALUES($1,'box','hash') RETURNING id",[randomUUID()]))
   await db.tx(q=>q('INSERT INTO organizations(id) VALUES($1) ON CONFLICT DO NOTHING',[office]))
   await db.tx(q=>q('INSERT INTO members(office,uid,role,active) VALUES($1,$2,$3,true)',[office,p.id,role]))
   return {uid:p.id,cookie:await db.tx(q=>issue(q,p.id,'',now,true))}
  }
  const owner=await create('manager','mcp-one'),employee=await create('employee','mcp-one'),other=await create('manager','mcp-two')
  const api=createMcpService(db,box)
  await assert.rejects(api(employee.cookie,employee.uid,'mcp-one',now,{op:'list'}),/manager_required/)
  const weak=await db.tx(q=>issue(q,owner.uid,'',now-700000,true))
  await assert.rejects(api(weak,owner.uid,'mcp-one',now,{op:'register',name:'fixture',transport:'streamable-http',endpoint:f.endpoint}),/reauth/)
  const call=(body:object)=>api(owner.cookie,owner.uid,'mcp-one',now,body)
  const registered=await call({op:'register',name:'fixture',transport:'streamable-http',endpoint:f.endpoint})
  assert.equal((await api(other.cookie,other.uid,'mcp-two',now,{op:'list'})).servers.length,0)
  assert.equal((await call({op:'discover',serverId:registered.id})).count,1)
  const [t]=(await call({op:'list'})).tools
  await assert.rejects(call({op:'execute',toolId:t.id,arguments:{query:'x'}}),/mcp_tool_not_approved/)
  await call({op:'approveTool',toolId:t.id,permission:'read',agents:['research_analyst']})
  const mission=randomUUID()
  await db.tx(async q=>{await scope(q,owner.uid,'mcp-one');await q("INSERT INTO nexus_missions(id,office,created_by,objective,status,payload,created_at,updated_at) VALUES($1,'mcp-one',$2,'fixture','queued',$3,$4,$4)",[mission,owner.uid,box.seal('mission:'+mission,'{}'),now]);await q("INSERT INTO nexus_agent_configs(office,agent_id,enabled,usage_limit,updated_at) VALUES('mcp-one','research_analyst',true,1,$1)",[now]);await grantMissionExecution(q,owner.uid,'mcp-one',mission,now)})
  assert.equal((await executeAgentMcpTool(db,box,owner.uid,'mcp-one',mission,'research_analyst',t.id,{query:'x'})).untrusted,true)
  await assert.rejects(executeAgentMcpTool(db,box,owner.uid,'mcp-one',mission,'research_analyst',t.id,{query:'x'}),/agent_limit_exceeded/)
  await call({op:'approveTool',toolId:t.id,permission:'sensitive',agents:[]})
  const pending=await call({op:'execute',toolId:t.id,arguments:{query:'x'}});assert.equal(pending.status,'awaiting_approval')
  assert.equal((await call({op:'approveExecution',approvalId:pending.approvalId})).status,'completed')
  await assert.rejects(call({op:'approveExecution',approvalId:pending.approvalId}),/mcp_approval_not_found/)
  await call({op:'revokeTool',toolId:t.id})
  await assert.rejects(call({op:'execute',toolId:t.id,arguments:{query:'x'}}),/mcp_tool_not_approved/)
 }finally{await f.close();await db.close()}
})
