import {randomUUID} from 'node:crypto'
import {z} from 'zod'
import {audit,requireAccess,scope,type Store,type SQL} from './db.ts'
import {authenticate,membership,hasRecentStepUp} from './accounts.ts'
import type {Vault} from './security.ts'
import {connectorTarget,connectorRequest} from './batch8-connectors.ts'
import {externalJson} from './batch8-http.ts'
import {refreshConnector} from './connector-oauth.ts'
import {meterOperation} from './production-usage.ts'
const command=z.discriminatedUnion('op',[
 z.object({op:z.literal('list')}).strict(),
 z.object({op:z.literal('link'),source:z.string().max(40),target:z.string().max(40)}).strict(),
 z.object({op:z.literal('unlink'),id:z.uuid()}).strict(),
 z.object({op:z.literal('grant'),agentId:z.uuid(),connectorId:z.uuid(),department:z.string().max(40),read:z.boolean(),draft:z.string().min(1).max(4000).optional()}).strict(),
 z.object({op:z.literal('revokeGrant'),id:z.uuid()}).strict(),
])
export function collaborationApi(db:Store,box:Vault){
 return async(cookie:string,uid:number,office:string,now:number,input:unknown)=>db.tx(async q=>{
  const parsed=command.safeParse(input);requireAccess(parsed.success,'invalid',400);const c=parsed.data
  const u=await authenticate(q,cookie,now,c.op!=='list');requireAccess(Number(u.id)===uid,'signin',401);await scope(q,uid,office)
  requireAccess(await membership(q,uid,office,u.strong)==='manager','manager_required')
  if(c.op!=='list')requireAccess(hasRecentStepUp(u,now),'reauth')
  if(c.op==='list')return {links:await q('SELECT * FROM nexus_department_links WHERE office=$1 ORDER BY created_at DESC LIMIT 100',[office]),grants:(await q('SELECT * FROM nexus_agent_connector_grants WHERE office=$1 ORDER BY created_at DESC LIMIT 100',[office])).map(({draft_box,...r})=>({...r,draft:draft_box?box.open('agent-connector-draft:'+office+':'+r.id,draft_box):null}))}
  if(c.op==='link'){
   requireAccess(c.source!==c.target,'collaboration_cycle')
   await q('SELECT id FROM organizations WHERE id=$1 FOR UPDATE',[office])
   const rows=await q('SELECT department FROM nexus_departments WHERE office=$1 AND department IN ($2,$3) AND enabled AND revoked_at IS NULL',[office,c.source,c.target])
   requireAccess(rows.length===2,'department_not_enabled')
   const existing=await q('SELECT source,target FROM nexus_department_links WHERE office=$1 AND revoked_at IS NULL',[office])
   requireAccess(existing.length<36,'collaboration_link_limit',429)
   const edges=[...existing,{source:c.source,target:c.target}]
   const visit=(at:string,seen:Set<string>):boolean=>{if(seen.has(at))return false;const next=new Set(seen);next.add(at);return edges.filter(e=>e.source===at).every(e=>visit(e.target,next))}
   requireAccess(edges.every(e=>visit(e.source,new Set())),'collaboration_cycle',409)
   requireAccess(edges.filter(e=>e.source===c.source).length<=2,'collaboration_fanout_limit')
   const id=randomUUID();await q('INSERT INTO nexus_department_links(id,office,source,target,owner_uid,created_at) VALUES($1,$2,$3,$4,$5,$6)',[id,office,c.source,c.target,uid,now]);await audit(q,uid,'collaboration.linked',true,office);return {id}
  }
  if(c.op==='unlink'){await q('UPDATE nexus_department_links SET revoked_at=$1 WHERE office=$2 AND id=$3 AND revoked_at IS NULL',[now,office,c.id]);await q("UPDATE nexus_custom_runs SET status='canceled',updated_at=$1 WHERE office=$2 AND department_link_id=$3 AND status IN ('submitted','working')",[now,office,c.id]);await audit(q,uid,'collaboration.revoked',true,office);return {ok:true}}
  if(c.op==='grant'){
   requireAccess(c.read||c.draft,'empty_grant');const [a]=await q('SELECT id FROM nexus_custom_agents WHERE office=$1 AND id=$2 AND enabled AND revoked_at IS NULL',[office,c.agentId])
   const [r]=await q('SELECT * FROM nexus_connectors WHERE office=$1 AND id=$2 AND revoked_at IS NULL',[office,c.connectorId])
   requireAccess(a&&r&&(!c.draft||r.write_enabled),'connector_grant_invalid')
   if(c.department){const [d]=await q('SELECT id FROM nexus_departments WHERE office=$1 AND department=$2 AND agent_id=$3 AND enabled AND revoked_at IS NULL',[office,c.department,c.agentId]);requireAccess(d,'department_not_enabled')}
   if(c.draft)connectorTarget(r.provider,r.endpoint,r.resource,c.draft)
   const [n]=await q('SELECT count(*)::int AS count FROM nexus_agent_connector_grants WHERE office=$1 AND agent_id=$2 AND department=$3 AND revoked_at IS NULL',[office,c.agentId,c.department]);requireAccess(n.count<3,'connector_grant_limit')
   const id=randomUUID();await q('INSERT INTO nexus_agent_connector_grants(id,office,agent_id,connector_id,department,allow_read,allow_draft,draft_box,owner_uid,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[id,office,c.agentId,c.connectorId,c.department,c.read,!!c.draft,c.draft?box.seal('agent-connector-draft:'+office+':'+id,c.draft):null,uid,now]);await audit(q,uid,'connector.agent_grant',true,office);return {id}
  }
  if(c.op==='revokeGrant'){await q('UPDATE nexus_agent_connector_grants SET revoked_at=$1 WHERE office=$2 AND id=$3 AND revoked_at IS NULL',[now,office,c.id]);await audit(q,uid,'connector.agent_grant_revoked',true,office);return {ok:true}}
  throw new Error('invalid_collaboration_command')
 })
}
export async function authorizedConnectorGrants(q:SQL,run:any){
 return q('SELECT id,connector_id,allow_read,allow_draft FROM nexus_agent_connector_grants WHERE office=$1 AND agent_id=$2 AND department=$3 AND revoked_at IS NULL ORDER BY created_at,id LIMIT 3',[run.office,run.agent_id,run.department||''])
}
/** Automatic read, or exact preconfigured draft only. Untrusted provider data is never interpreted as a call. */
export async function executeGrantedConnector(db:Store,box:Vault,run:any,grant:any,check:(q:SQL)=>Promise<unknown>,origin:string,signal:AbortSignal,transport=externalJson){
 if(grant.allow_read)await refreshConnector(db,box,origin,run.office,Number(run.owner_uid),grant.connector_id)
 return db.tx(async q=>{
  await check(q);requireAccess(!signal.aborted,'agent_call_canceled')
  const [r]=await q(`SELECT g.*,c.provider,c.endpoint,c.resource,c.credential_box,c.write_enabled,c.expires_at,c.refresh_state FROM nexus_agent_connector_grants g JOIN nexus_connectors c ON c.office=g.office AND c.id=g.connector_id WHERE g.office=$1 AND g.id=$2 AND g.agent_id=$3 AND g.department=$4 AND g.revoked_at IS NULL AND c.revoked_at IS NULL FOR SHARE OF g,c`,[run.office,grant.id,run.agent_id,run.department||''])
  requireAccess(r,'connector_grant_revoked')
  let data:unknown
  if(r.allow_read){requireAccess(Number(r.expires_at)>Date.now()&&r.refresh_state==='ready','connector_expired');const result=await connectorRequest(r.provider,r.endpoint,r.resource,box.open<string>('connector-credential:'+run.office+':'+r.connector_id,r.credential_box),undefined,undefined,signal,transport);const encoded=JSON.stringify(result);requireAccess(encoded.length<=32768,'connector_agent_result_limit');data=result}
  if(r.allow_draft){
   requireAccess(r.write_enabled&&r.draft_box&&Number(r.expires_at)>Date.now(),'connector_write_not_allowed')
   const message=box.open<string>('agent-connector-draft:'+run.office+':'+r.id,r.draft_box)
   connectorTarget(r.provider,r.endpoint,r.resource,message)
   const id=randomUUID()
   await q("INSERT INTO nexus_connector_actions(id,office,connector_id,action_key,input_box,status,created_at,updated_at) VALUES($1,$2,$3,$4,$5,'pending',$6,$6) ON CONFLICT(office,connector_id,action_key) DO NOTHING",[id,run.office,r.connector_id,'agent:'+run.id+':'+r.id,box.seal('connector-action:'+run.office+':'+id,message),Date.now()])
  }
  await audit(q,Number(run.owner_uid),'connector.agent_operation',true,run.office)
  return {untrusted:true,data,draftPending:!!r.allow_draft}
 })
}
