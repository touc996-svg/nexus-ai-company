import {randomUUID,randomBytes,createHash} from 'node:crypto'
import {z} from 'zod'
import {audit,requireAccess,scope,type Store} from './db.ts'
import {authenticate,membership,hasRecentStepUp} from './accounts.ts'
import type {Vault} from './security.ts'
import {externalJson} from './batch8-http.ts'
import {connectorTarget} from './batch8-connectors.ts'
import {productionManager} from './production-usage.ts'
const provider=z.enum(['Google Calendar','Microsoft Teams','Microsoft Outlook'])
type Provider=z.infer<typeof provider>
const hash=(s:string)=>createHash('sha256').update(s).digest('hex')
const key=(kind:string,office:string,id:string)=>kind+':'+office+':'+id
export function oauthSettings(p:Provider,origin:string,env=process.env){
 const google=p==='Google Calendar',tenant=env.NEXUS_MS_TENANT||''
 const clientId=google?env.NEXUS_GOOGLE_CLIENT_ID:env.NEXUS_MS_CLIENT_ID,secret=google?env.NEXUS_GOOGLE_CLIENT_SECRET:env.NEXUS_MS_CLIENT_SECRET
 requireAccess(clientId&&secret&&(google||z.uuid().safeParse(tenant).success),'oauth_not_configured',503)
 const base='https://login.microsoftonline.com/'+tenant+'/oauth2/v2.0'
 return {clientId,secret,redirect:origin+'/auth/connector/callback',authorize:google?'https://accounts.google.com/o/oauth2/v2/auth':base+'/authorize',token:google?'https://oauth2.googleapis.com/token':base+'/token',host:google?'oauth2.googleapis.com':'login.microsoftonline.com',scopes:google?'https://www.googleapis.com/auth/calendar.events.readonly':p==='Microsoft Teams'?'offline_access https://graph.microsoft.com/Team.ReadBasic.All':'offline_access https://graph.microsoft.com/Mail.Read',endpoint:google?'https://www.googleapis.com':'https://graph.microsoft.com'}
}
const tokenResponse=z.object({access_token:z.string().min(1).max(8192).regex(/^[\x21-\x7e]+$/),refresh_token:z.string().min(1).max(8192).regex(/^[\x21-\x7e]+$/).optional(),expires_in:z.coerce.number().int().min(60).max(86400),token_type:z.string().refine(v=>v.toLowerCase()==='bearer')})
async function exchange(p:Provider,origin:string,fields:Record<string,string>,transport=externalJson){
 const s=oauthSettings(p,origin),result=await transport(s.token,s.host,'POST','',new URLSearchParams({...fields,client_id:s.clientId,client_secret:s.secret}).toString(),undefined,{'content-type':'application/x-www-form-urlencoded'})
 const parsed=tokenResponse.safeParse(result);requireAccess(parsed.success,'oauth_token_invalid',502);return parsed.data
}
export async function beginConnectorOAuth(db:Store,box:Vault,origin:string,cookie:string,uid:number,office:string,now:number,input:unknown){
 const parsed=z.object({provider,resource:z.string().min(1).max(300)}).strict().safeParse(input);requireAccess(parsed.success,'invalid',400)
 const c=parsed.data,s=oauthSettings(c.provider,origin);connectorTarget(c.provider,s.endpoint,c.resource)
 const id=randomUUID(),secret=randomBytes(32).toString('base64url'),state=uid+'.'+office+'.'+secret,verifier=randomBytes(48).toString('base64url')
 await db.tx(async q=>{
  const u=await authenticate(q,cookie,now,true);requireAccess(Number(u.id)===uid,'signin',401);await scope(q,uid,office)
  requireAccess(await membership(q,uid,office,u.strong)==='manager'&&hasRecentStepUp(u,now),'reauth')
  await q('INSERT INTO nexus_oauth_flows(id,office,owner_uid,provider,resource,state_hash,verifier_box,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[id,office,uid,c.provider,c.resource,hash(state),box.seal(key('oauth-verifier',office,id),verifier),now+600000])
  await audit(q,uid,'connector.oauth_started',true,office)
 })
 const url=new URL(s.authorize)
 for(const [k,v] of Object.entries({client_id:s.clientId,redirect_uri:s.redirect,response_type:'code',scope:s.scopes,state,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256',...(c.provider==='Google Calendar'?{access_type:'offline',prompt:'consent'}:{})}))url.searchParams.set(k,v)
 return {url:url.href}
}
export async function finishConnectorOAuth(db:Store,box:Vault,origin:string,cookie:string,state:string,code:string,now:number,transport=externalJson){
 const m=/^(\d{1,10})\.([a-z0-9-]{1,24})\.([A-Za-z0-9_-]{43})$/.exec(state);requireAccess(m&&code.length>0&&code.length<=4096,'oauth_state_invalid',400)
 const uid=Number(m[1]),office=m[2]
 const flow=await db.tx(async q=>{
  const u=await authenticate(q,cookie,now,true);requireAccess(Number(u.id)===uid,'signin',401);await scope(q,uid,office)
  requireAccess(await membership(q,uid,office,u.strong)==='manager'&&hasRecentStepUp(u,now),'reauth')
  const [f]=await q('SELECT * FROM nexus_oauth_flows WHERE office=$1 AND owner_uid=$2 AND state_hash=$3 AND used_at IS NULL AND expires_at>$4 FOR UPDATE',[office,uid,hash(state),now])
  requireAccess(f,'oauth_state_invalid',400);await q('UPDATE nexus_oauth_flows SET used_at=$1 WHERE id=$2',[now,f.id]);return f
 })
 const p=provider.parse(flow.provider),s=oauthSettings(p,origin)
 const result=await exchange(p,origin,{grant_type:'authorization_code',code,code_verifier:box.open<string>(key('oauth-verifier',office,flow.id),flow.verifier_box),redirect_uri:s.redirect},transport)
 requireAccess(result.refresh_token,'oauth_refresh_unavailable',502)
 const id=randomUUID()
 await db.tx(async q=>{await productionManager(q,office,uid);await q('INSERT INTO nexus_connectors(id,office,provider,endpoint,resource,credential_box,refresh_box,oauth_provider,owner_uid,write_enabled,expires_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$3,$8,false,$9,$10)',[id,office,p,s.endpoint,flow.resource,box.seal(key('connector-credential',office,id),result.access_token),box.seal(key('connector-refresh',office,id),result.refresh_token),uid,now+result.expires_in*1000,now]);await audit(q,uid,'connector.oauth_connected',true,office)})
 return {id}
}
/** Refresh is single-flight under durable claim. A crash or uncertain rotating-token exchange requires reauthorization. */
export async function refreshConnector(db:Store,box:Vault,origin:string,office:string,uid:number,id:string,now=Date.now(),transport=externalJson){
 const row=await db.tx(async q=>{
  await productionManager(q,office,uid)
  const [r]=await q('SELECT * FROM nexus_connectors WHERE id=$1 AND office=$2 AND revoked_at IS NULL FOR UPDATE',[id,office]);requireAccess(r,'connector_revoked')
  if(!r.oauth_provider){requireAccess(Number(r.expires_at)>now,'connector_expired');return null}
  requireAccess(r.refresh_state==='ready'&&r.refresh_box,'oauth_reconnect_required',409)
  if(Number(r.expires_at)>now+60000)return null
  await q("UPDATE nexus_connectors SET refresh_state='refreshing' WHERE id=$1 AND office=$2",[id,office]);return r
 })
 if(!row)return
 try{
  const p=provider.parse(row.oauth_provider),old=box.open<string>(key('connector-refresh',office,id),row.refresh_box)
  const result=await exchange(p,origin,{grant_type:'refresh_token',refresh_token:old},transport)
  await db.tx(async q=>{await productionManager(q,office,uid);const changed=await q("UPDATE nexus_connectors SET credential_box=$1,refresh_box=$2,expires_at=$3,updated_at=$4,refresh_state='ready' WHERE id=$5 AND office=$6 AND revoked_at IS NULL AND refresh_state='refreshing' RETURNING id",[box.seal(key('connector-credential',office,id),result.access_token),box.seal(key('connector-refresh',office,id),result.refresh_token||old),Date.now()+result.expires_in*1000,Date.now(),id,office]);requireAccess(changed.length===1,'connector_revoked');await audit(q,uid,'connector.oauth_refreshed',true,office)})
 }catch{await db.tx(async q=>{await productionManager(q,office,uid);await q("UPDATE nexus_connectors SET refresh_state='reconnect' WHERE office=$1 AND id=$2 AND revoked_at IS NULL AND refresh_state='refreshing'",[office,id])}).catch(()=>{});requireAccess(false,'oauth_reconnect_required',409)}
}
