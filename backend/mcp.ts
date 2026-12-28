import {meterOperation} from './production-usage.ts'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { authenticate, membership, hasRecentStepUp } from './accounts.ts'
import { audit, scope, requireAccess, type Store, type SQL } from './db.ts'
import type { Vault } from './security.ts'
import { authorizeMissionExecution, authorizeAgentProfile } from './agent-authorization.ts'
import { allowedCommand, resolveMcpEndpoint, discoverMcp, invokeMcp, validSchema, type McpTransport } from './mcp-transport.ts'
import { monthStart } from './costs.ts'

const id=z.string().uuid(), permissions=z.enum(['read','write','sensitive']), agents=z.array(z.string().regex(/^[a-z][a-z0-9_]{1,63}$/)).max(50)
const input=z.discriminatedUnion('op',[
 z.object({op:z.literal('list')}).strict(),
 z.object({op:z.literal('register'),name:z.string().trim().min(1).max(100),transport:z.enum(['streamable-http','stdio']),endpoint:z.string().url().max(2048).optional(),commandId:z.string().regex(/^[a-z][a-z0-9_-]{1,63}$/).optional(),args:z.array(z.string().max(256)).max(32).optional(),credential:z.string().regex(/^[\x21-\x7e]{1,8192}$/).optional()}).strict(),
 z.object({op:z.literal('test'),serverId:id}).strict(),z.object({op:z.literal('discover'),serverId:id}).strict(),
 z.object({op:z.literal('approveTool'),toolId:id,permission:permissions,agents}).strict(),
 z.object({op:z.literal('revokeTool'),toolId:id}).strict(),z.object({op:z.literal('revokeServer'),serverId:id}).strict(),
 z.object({op:z.literal('execute'),toolId:id,arguments:z.record(z.string(),z.unknown())}).strict(),
 z.object({op:z.literal('approveExecution'),approvalId:id}).strict()
])
async function manager(q:SQL,cookie:string,uid:number,office:string,now:number,step=false) {
 const u=await authenticate(q,cookie,now,true);requireAccess(Number(u.id)===uid,'signin',401);await scope(q,uid,office)
 requireAccess(await membership(q,uid,office,u.strong)==='manager','manager_required')
 if(step)requireAccess(hasRecentStepUp(u,now),'reauth')
}
function config(row:any,box:Vault,office:string):McpTransport {
 return {transport:row.transport,endpoint:row.endpoint,command_id:row.command_id,args:row.args,credential:row.credentials_box?box.open<string>('mcp-credentials:'+office+':'+(row.server_id||row.id),row.credentials_box):undefined}
}
async function tool(q:SQL,office:string,id:string) {
 const [row]=await q(`SELECT t.*,s.transport,s.endpoint,s.command_id,s.args,s.credentials_box FROM nexus_mcp_tools t JOIN nexus_mcp_servers s ON s.id=t.server_id AND s.office=t.office WHERE t.id=$1 AND t.office=$2 AND t.approved AND t.revoked_at IS NULL AND s.revoked_at IS NULL FOR SHARE OF t,s`,[id,office])
 requireAccess(row,'mcp_tool_not_approved');return row
}
function validate(row:any,args:Record<string,unknown>) {
 requireAccess(Buffer.byteLength(JSON.stringify(args))<=65536&&validSchema(JSON.parse(row.input_schema),args),'mcp_tool_input_invalid',400)
}
export function createMcpService(db:Store,box:Vault) {
 return async(cookie:string,uid:number,office:string,now:number,raw:unknown,signal?:AbortSignal):Promise<Record<string,any>>=>{
  const parsed=input.safeParse(raw);requireAccess(parsed.success,'invalid',400);const c=parsed.data
  // Commit the one-shot intent before dispatch; a process crash cannot restore pending status.
  if(c.op==='approveExecution'){
   const prepared=await db.tx(async q=>{
    await manager(q,cookie,uid,office,now,true)
    const [a]=await q("SELECT * FROM nexus_mcp_approvals WHERE id=$1 AND office=$2 AND status='pending' AND created_at>$3 FOR UPDATE",[c.approvalId,office,now-600000])
    requireAccess(a,'mcp_approval_not_found',404)
    const t=await tool(q,office,a.tool_id),args=box.open<Record<string,unknown>>('mcp-approval:'+office+':'+a.id,a.arguments_box)
    validate(t,args);await meterOperation(q,office,'mcp',now);await q("UPDATE nexus_mcp_approvals SET status='executing' WHERE id=$1",[a.id]);return {args,toolId:a.tool_id}
   })
   try{
    const result=await db.tx(async q=>{
     await manager(q,cookie,uid,office,Date.now(),true)
     const t=await tool(q,office,prepared.toolId);validate(t,prepared.args)
     const result=await invokeMcp(config(t,box,office),t.name,prepared.args,t.output_schema?JSON.parse(t.output_schema):null,signal)
     await q("UPDATE nexus_mcp_approvals SET status='completed' WHERE id=$1 AND status='executing'",[c.approvalId]);await audit(q,uid,'mcp.execution.completed',true,office);return result
    });return {status:'completed',...result}
   }catch{
    await db.tx(async q=>{await scope(q,uid,office);await q("UPDATE nexus_mcp_approvals SET status='unknown' WHERE id=$1 AND office=$2 AND status='executing'",[c.approvalId,office]);await audit(q,uid,'mcp.execution.uncertain',false,office)})
    return {status:'unknown',error:'mcp_execution_uncertain'}
   }
  }
  return db.tx(async q=>{
   await manager(q,cookie,uid,office,now,['register','approveTool','revokeTool','revokeServer'].includes(c.op))
   if(c.op==='list'){
    return {servers:await q('SELECT id,name,transport,status,updated_at FROM nexus_mcp_servers WHERE office=$1 ORDER BY created_at DESC LIMIT 100',[office]),tools:await q('SELECT id,server_id,name,description,input_schema,permission,approved,allowed_agents,revoked_at FROM nexus_mcp_tools WHERE office=$1 ORDER BY name LIMIT 1000',[office]),approvals:await q("SELECT id,tool_id,status,created_at FROM nexus_mcp_approvals WHERE office=$1 AND status IN ('pending','executing','unknown') ORDER BY created_at DESC LIMIT 100",[office])}
   }
   if(c.op==='register'){
    if(c.transport==='streamable-http'){requireAccess(c.endpoint&&!c.commandId&&!c.args,'mcp_endpoint_invalid',400);try{await resolveMcpEndpoint(c.endpoint)}catch{requireAccess(false,'mcp_endpoint_invalid',400)}}
    else{requireAccess(c.commandId&&!c.endpoint&&!c.credential,'mcp_stdio_configuration',400);try{allowedCommand(c.commandId,c.args||[])}catch{requireAccess(false,'mcp_stdio_command_not_allowed',400)}}
    const key=randomUUID()
    await q('INSERT INTO nexus_mcp_servers(id,office,name,transport,endpoint,command_id,args,credentials_box,created_by,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10)',[key,office,c.name,c.transport,c.endpoint||null,c.commandId||null,JSON.stringify(c.args||[]),c.credential?box.seal('mcp-credentials:'+office+':'+key,c.credential):null,uid,now]);await audit(q,uid,'mcp.server.registered',true,office);return {id:key,status:'unverified'}
   }
   if(c.op==='test'||c.op==='discover'){
    const [s]=await q('SELECT * FROM nexus_mcp_servers WHERE id=$1 AND office=$2 AND revoked_at IS NULL FOR UPDATE',[c.serverId,office]);requireAccess(s,'mcp_server_not_found',404)
    let tools
    try{tools=await discoverMcp(config(s,box,office),signal)}catch{await q("UPDATE nexus_mcp_servers SET status='error',updated_at=$1 WHERE id=$2",[now,s.id]);await audit(q,uid,'mcp.connection.failed',false,office);return {status:'error',error:'mcp_connection_failed'}}
    await q("UPDATE nexus_mcp_servers SET status='connected',updated_at=$1 WHERE id=$2",[now,s.id])
    if(c.op==='discover'){
     for(const t of tools)await q(`INSERT INTO nexus_mcp_tools(id,office,server_id,name,description,input_schema,output_schema,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
      ON CONFLICT(server_id,name) DO UPDATE SET description=EXCLUDED.description,input_schema=EXCLUDED.input_schema,output_schema=EXCLUDED.output_schema,approved=CASE WHEN nexus_mcp_tools.input_schema IS DISTINCT FROM EXCLUDED.input_schema OR nexus_mcp_tools.output_schema IS DISTINCT FROM EXCLUDED.output_schema THEN false ELSE nexus_mcp_tools.approved END,updated_at=EXCLUDED.updated_at WHERE nexus_mcp_tools.revoked_at IS NULL`,[randomUUID(),office,s.id,t.name,String(t.description||'').slice(0,1000),JSON.stringify(t.inputSchema),t.outputSchema?JSON.stringify(t.outputSchema):null,now])
     await q('UPDATE nexus_mcp_tools SET approved=false,updated_at=$1 WHERE server_id=$2 AND office=$3 AND NOT(name=ANY($4::text[]))',[now,s.id,office,tools.map(t=>t.name)])
    }
    await audit(q,uid,'mcp.connection.tested',true,office);return {status:'connected',count:tools.length,tools}
   }
   if(c.op==='approveTool'){
    const rows=await q('UPDATE nexus_mcp_tools SET approved=true,permission=$1,allowed_agents=$2,updated_at=$3 WHERE id=$4 AND office=$5 AND revoked_at IS NULL RETURNING id',[c.permission,JSON.stringify([...new Set(c.agents)]),now,c.toolId,office]);requireAccess(rows.length,'mcp_tool_not_found',404);await audit(q,uid,'mcp.tool.approved',true,office);return {ok:true}
   }
   if(c.op==='revokeTool'||c.op==='revokeServer'){
    if(c.op==='revokeTool'){const rows=await q('UPDATE nexus_mcp_tools SET approved=false,revoked_at=$1,updated_at=$1 WHERE id=$2 AND office=$3 AND revoked_at IS NULL RETURNING id',[now,c.toolId,office]);requireAccess(rows.length,'mcp_tool_not_found',404)}
    else{const rows=await q("UPDATE nexus_mcp_servers SET status='revoked',revoked_at=$1,updated_at=$1 WHERE id=$2 AND office=$3 AND revoked_at IS NULL RETURNING id",[now,c.serverId,office]);requireAccess(rows.length,'mcp_server_not_found',404);await q('UPDATE nexus_mcp_tools SET approved=false,revoked_at=$1,updated_at=$1 WHERE server_id=$2 AND office=$3 AND revoked_at IS NULL',[now,c.serverId,office])}
    await audit(q,uid,'mcp.revoked',true,office);return {ok:true}
   }
   if(c.op==='execute'){
    const t=await tool(q,office,c.toolId);validate(t,c.arguments)
    if(t.permission!=='read'){
     const approvalId=randomUUID();await q("INSERT INTO nexus_mcp_approvals(id,office,tool_id,arguments_box,status,requested_by,created_at) VALUES($1,$2,$3,$4,'pending',$5,$6)",[approvalId,office,t.id,box.seal('mcp-approval:'+office+':'+approvalId,c.arguments),uid,now]);await audit(q,uid,'mcp.execution.requested',true,office);return {status:'awaiting_approval',approvalId}
    }
    await meterOperation(q,office,'mcp',now)
    try{const result=await invokeMcp(config(t,box,office),t.name,c.arguments,t.output_schema?JSON.parse(t.output_schema):null,signal);await audit(q,uid,'mcp.execution.completed',true,office);return {status:'completed',...result}}catch{await audit(q,uid,'mcp.execution.uncertain',false,office);return {status:'unknown',error:'mcp_execution_uncertain'}}
   }
   throw Error('invalid')
  })
 }
}
export async function discoverAgentMcpTools(db:Store,uid:number,office:string,mission:string,agent:string) {
 return db.tx(async q=>{
  await authorizeMissionExecution(q,uid,office,mission,Date.now());await authorizeAgentProfile(q,office,agent)
  const rows=await q("SELECT t.id,t.name,t.description,t.input_schema,t.allowed_agents FROM nexus_mcp_tools t JOIN nexus_mcp_servers s ON s.id=t.server_id AND s.office=t.office WHERE t.office=$1 AND t.approved AND t.permission='read' AND t.revoked_at IS NULL AND s.revoked_at IS NULL",[office])
  return rows.filter(t=>JSON.parse(t.allowed_agents).includes(agent)).map(({allowed_agents,...t})=>t)
 })
}
export async function executeAgentMcpTool(db:Store,box:Vault,uid:number,office:string,mission:string,agent:string,toolId:string,args:Record<string,unknown>,signal?:AbortSignal) {
 const now=Date.now(),month=monthStart(now)
 const authorize=async(q:SQL)=>{
  requireAccess(!signal?.aborted,'mcp_cancelled',409)
  await authorizeMissionExecution(q,uid,office,mission,Date.now(),true);await authorizeAgentProfile(q,office,agent)
  const t=await tool(q,office,toolId);requireAccess(t.permission==='read'&&JSON.parse(t.allowed_agents).includes(agent),'mcp_tool_not_authorized');validate(t,args);return t
 }
 await db.tx(async q=>{
  await authorize(q);const [p]=await q('SELECT enabled,usage_limit,cost_limit_usd FROM nexus_agent_configs WHERE office=$1 AND agent_id=$2 FOR SHARE',[office,agent]);requireAccess(p?.enabled,'agent_disabled')
  const rows=await q(`INSERT INTO nexus_agent_usage(office,agent_id,month_start,calls,reserved_usd,cost_usd,updated_at) VALUES($1,$2,$3,1,0,0,$4)
   ON CONFLICT(office,agent_id,month_start) DO UPDATE SET calls=nexus_agent_usage.calls+1,updated_at=EXCLUDED.updated_at
   WHERE nexus_agent_usage.calls<$5 AND nexus_agent_usage.reserved_usd+nexus_agent_usage.cost_usd<=$6 RETURNING calls`,[office,agent,month,now,p.usage_limit,p.cost_limit_usd])
  requireAccess(rows.length===1,'agent_limit_exceeded',429);await meterOperation(q,office,'mcp',now)
 })
 return db.tx(async q=>{const t=await authorize(q);const result=await invokeMcp(config(t,box,office),t.name,args,t.output_schema?JSON.parse(t.output_schema):null,signal);await audit(q,uid,'mcp.agent.executed',true,office);return result})
}
