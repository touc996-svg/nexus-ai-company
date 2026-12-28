import {createHmac,timingSafeEqual,createHash} from 'node:crypto'
import { externalJson } from './batch8-http.ts'
import { requireAccess } from './db.ts'
import { z } from 'zod'
export const connectorProviders=['Salesforce','HubSpot','Slack','Microsoft Teams','Google Calendar','Microsoft Outlook','GitHub','Jira','Stripe'] as const
export type ConnectorProvider=typeof connectorProviders[number]
const staticHosts:Partial<Record<ConnectorProvider,string>>={'HubSpot':'api.hubapi.com','Slack':'slack.com','Microsoft Teams':'graph.microsoft.com','Microsoft Outlook':'graph.microsoft.com','Google Calendar':'www.googleapis.com','GitHub':'api.github.com','Stripe':'api.stripe.com'}
export function connectorTarget(provider:ConnectorProvider, origin:string, resource:string, write?:string) {
 const u=new URL(origin)
 const host=staticHosts[provider]
 requireAccess(u.pathname==='/'&&!u.search&&!u.hash&&!u.username&&!u.password,'connector_origin')
 requireAccess(host?u.hostname===host:provider==='Salesforce'?/^[a-z0-9-]+\.my\.salesforce\.com$/.test(u.hostname):/^[a-z0-9-]+\.atlassian\.net$/.test(u.hostname),'connector_host')
 requireAccess(u.protocol==='https:'&&!u.port,'connector_transport')
 requireAccess(!resource.split('/').some(part=>part==='.'||part==='..'),'connector_resource')
 const r=encodeURIComponent(resource)
 let path='', body:unknown, headers:Record<string,string>={}
 switch(provider){
  case 'Salesforce':path=write?'/services/data/v61.0/sobjects/Task':'/services/data/v61.0/query?q='+encodeURIComponent('SELECT Id,Name FROM Account LIMIT 50');body=write?{Subject:write,Status:'Not Started',Priority:'Normal'}:undefined;break
  case 'HubSpot':path=write?'/crm/v3/objects/notes':'/crm/v3/objects/contacts?limit=50';body=write?{properties:{hs_timestamp:new Date().toISOString(),hs_note_body:write}}:undefined;break
  case 'Slack':path=write?'/api/chat.postMessage':'/api/conversations.list?limit=50';body=write?{channel:resource,text:write}:undefined;break
  case 'Microsoft Teams':path=write?'/v1.0/teams/'+encodeURIComponent(resource.split('/')[0])+'/channels/'+encodeURIComponent(resource.split('/')[1]||'')+'/messages':'/v1.0/me/joinedTeams?$top=50';body=write?{body:{contentType:'text',content:write}}:undefined;break
  case 'Google Calendar':path='/calendar/v3/calendars/'+r+'/events'+(write?'?sendUpdates=none':'?maxResults=50');if(write){const event=z.object({summary:z.string().max(200),start:z.object({dateTime:z.iso.datetime({offset:true})}),end:z.object({dateTime:z.iso.datetime({offset:true})})}).strict().parse(JSON.parse(write));requireAccess(Date.parse(event.end.dateTime)>Date.parse(event.start.dateTime),'connector_event_time');body=event}break
  case 'Microsoft Outlook':path=write?'/v1.0/me/sendMail':'/v1.0/me/messages?$top=50&$select=id,subject,receivedDateTime';body=write?{message:{subject:'Nexus approved message',body:{contentType:'Text',content:write},toRecipients:[{emailAddress:{address:z.email().parse(resource)}}]},saveToSentItems:true}:undefined;break
  case 'GitHub':requireAccess(/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(resource),'connector_repository');path='/repos/'+resource.split('/').map(encodeURIComponent).join('/')+'/issues'+(write?'':'?per_page=50');body=write?{title:write}:undefined;headers={'x-github-api-version':'2022-11-28','user-agent':'NEXUS-AI'};break
  case 'Jira':path=write?'/rest/api/3/issue':'/rest/api/3/search/jql?maxResults=50&fields=summary,status';body=write?{fields:{project:{key:resource},summary:write,issuetype:{name:'Task'}}}:undefined;break
  case 'Stripe':path=write?'/v1/customers':'/v1/customers?limit=50';body=write?new URLSearchParams({description:write}).toString():undefined;headers={'content-type':'application/x-www-form-urlencoded'};break
 }
 return {url:u.origin+path,host:u.hostname,body,headers}
}
export async function connectorRequest(provider:ConnectorProvider, origin:string, resource:string, credential:string, write?:string, key?:string, signal?:AbortSignal, transport=externalJson) {
 const t=connectorTarget(provider,origin,resource,write)
 const call=(url:string)=>transport(url,t.host,write?'POST':'GET',credential,t.body,signal,{...t.headers,...(provider==='Stripe'&&key?{'idempotency-key':key}:{})})
 const result=await call(t.url)
 requireAccess(provider!=='Slack'||result.ok===true,'connector_provider_error',502)
 if(write)return result
 const pages=[result],base=new URL(t.url)
 let current=result
 for(let page=2;page<=3;page++){
  const next=new URL(t.url)
  if(provider==='Salesforce'&&typeof current.nextRecordsUrl==='string'){const candidate=new URL(current.nextRecordsUrl,base);requireAccess(candidate.origin===base.origin&&/^\/services\/data\/v61\.0\/query\/[a-zA-Z0-9_-]+$/.test(candidate.pathname),'connector_pagination_invalid');next.pathname=candidate.pathname;next.search=''}
  else if((provider==='Microsoft Teams'||provider==='Microsoft Outlook')&&typeof current['@odata.nextLink']==='string'){const candidate=new URL(current['@odata.nextLink']);requireAccess(candidate.origin===base.origin&&candidate.pathname===base.pathname,'connector_pagination_invalid');next.search=candidate.search}
  else if(provider==='HubSpot'&&current.paging?.next?.after)next.searchParams.set('after',String(current.paging.next.after))
  else if(provider==='Slack'&&current.response_metadata?.next_cursor)next.searchParams.set('cursor',String(current.response_metadata.next_cursor))
  else if(provider==='Google Calendar'&&current.nextPageToken)next.searchParams.set('pageToken',String(current.nextPageToken))
  else if(provider==='Jira'&&current.nextPageToken)next.searchParams.set('nextPageToken',String(current.nextPageToken))
  else if(provider==='Stripe'&&current.has_more&&Array.isArray(current.data)&&current.data.length)next.searchParams.set('starting_after',String(current.data.at(-1).id))
  else if(provider==='GitHub'&&Array.isArray(current)&&current.length===50)next.searchParams.set('page',String(page))
  else break
  requireAccess(next.href.length<=8192,'connector_pagination_limit')
  current=await call(next.href);requireAccess(provider!=='Slack'||current.ok===true,'connector_provider_error',502);pages.push(current)
  requireAccess(JSON.stringify(pages).length<=1048576,'connector_snapshot_limit')
 }
 return {pages,limit:3,untrusted:true}
}

/** Only configured signed webhook protocols are accepted. No event automatically performs mutations. */
export function verifyConnectorWebhook(provider:ConnectorProvider,secret:string,raw:Buffer,headers:Record<string,string|string[]|undefined>,now:number){
 const header=(name:string)=>typeof headers[name]==='string'?headers[name] as string:''
 const mac=(value:Buffer|string)=>createHmac('sha256',secret).update(value).digest('hex')
 const equal=(a:string,b:string)=>a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b))
 let event:string
 if(provider==='GitHub'){
  requireAccess(equal(header('x-hub-signature-256'),'sha256='+mac(raw)),'webhook_signature',401)
  // Signed content digest, not an attacker-controlled delivery header, is the replay key.
  event=createHash('sha256').update(raw).digest('hex')
 }else if(provider==='Slack'){
  const stamp=header('x-slack-request-timestamp')
  requireAccess(/^\d{10}$/.test(stamp)&&Math.abs(now-Number(stamp)*1000)<=300000,'webhook_timestamp',401)
  requireAccess(equal(header('x-slack-signature'),'v0='+mac(Buffer.concat([Buffer.from('v0:'+stamp+':'),raw]))),'webhook_signature',401)
  event=createHash('sha256').update(raw).digest('hex')
 }else if(provider==='Stripe'){
  const fields=header('stripe-signature').split(','),stamp=fields.find(s=>s.startsWith('t='))?.slice(2)||''
  requireAccess(/^\d{10}$/.test(stamp)&&Math.abs(now-Number(stamp)*1000)<=300000,'webhook_timestamp',401)
  const expected=mac(Buffer.concat([Buffer.from(stamp+'.'),raw]))
  requireAccess(fields.some(s=>s.startsWith('v1=')&&equal(s.slice(3),expected)),'webhook_signature',401)
  const body=JSON.parse(raw.toString());event=z.string().min(1).max(128).parse(body.id)
 }else throw Error('webhook_provider_unsupported')
 return event
}
