import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { request as http } from 'node:http'
import { request as https } from 'node:https'

const LIMIT=1_048_576
const VERSION='2025-11-25'
const versions=new Set([VERSION,'2025-06-18','2025-03-26'])
const fail=(code:string):never=>{throw Error(code)}
const check=(ok:unknown,code:string)=>{if(!ok)fail(code)}
const timeout=()=>Math.max(100,Math.min(60000,Number(process.env.NEXUS_MCP_TIMEOUT_MS)||15000))
export type McpTransport={transport:'streamable-http'|'stdio';endpoint?:string;command_id?:string;args?:string;credential?:string}
export type McpTool={name:string;description?:string;inputSchema:Record<string,unknown>;outputSchema?:Record<string,unknown>;annotations?:{readOnlyHint?:boolean}}

function privateAddress(ip:string):boolean {
 const a=ip.toLowerCase()
 if(a.startsWith('::ffff:'))return privateAddress(a.slice(7))
 if(a.includes(':')){const first=parseInt(a.split(':')[0]||'0',16);return !(first>=0x2000&&first<=0x3fff)||a.startsWith('2001:db8:')||a.startsWith('2002:')}
 const [x,y,z]=a.split('.').map(Number)
 return x===0||x===10||x===127||x===169&&y===254||x===172&&y>=16&&y<=31||x===192&&(y===168||y===0||y===2)||x===198&&(y===18||y===19||y===51&&z===100)||x===203&&y===0&&z===113||x===100&&y>=64&&y<=127||x>=224
}
export async function resolveMcpEndpoint(endpoint:string,allowHosts=process.env.NEXUS_MCP_ALLOWED_HOSTS||'',allowQuery=false) {
 const u=new URL(endpoint),host=u.hostname.replace(/^\[|\]$/g,'').toLowerCase()
 const allowed=allowHosts.split(',').map(x=>x.trim().toLowerCase())
 const local=process.env.NODE_ENV!=='production'&&['127.0.0.1','::1','localhost'].includes(host)&&u.protocol==='http:'
 check((u.protocol==='https:'&&(!u.port||u.port==='443'))||local,'mcp_endpoint_transport')
 check(!u.username&&!u.password&&(allowQuery||!u.search)&&!u.hash&&allowed.includes(host),'mcp_endpoint_not_approved')
 let timer:ReturnType<typeof setTimeout>|undefined
 const addresses=isIP(host)?[{address:host,family:isIP(host)}]:await Promise.race([lookup(host,{all:true}),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('mcp_dns_timeout')),3000)})]).finally(()=>clearTimeout(timer))
 check(addresses.length&&addresses.every(x=>!privateAddress(x.address)||local&&['127.0.0.1','::1'].includes(x.address)),'mcp_ssrf_blocked')
 return {url:u,host,address:addresses[0].address,family:addresses[0].family}
}
export function allowedCommand(id:string,args:string[]) {
 let entries:any
 try{entries=JSON.parse(process.env.NEXUS_MCP_STDIO_ALLOWLIST||'{}')}catch{fail('mcp_stdio_configuration')}
 const entry=Object.hasOwn(entries,id)?entries[id]:null
 const command=typeof entry==='string'?entry:entry?.command, expected=typeof entry==='string'?[]:entry?.args
 check(typeof command==='string'&&command.startsWith('/')&&Array.isArray(expected)&&JSON.stringify(expected)===JSON.stringify(args),'mcp_stdio_command_not_allowed')
 return command as string
}
type Exchange=(method:string,params?:unknown,notify?:boolean)=>Promise<any>
function httpExchange(config:McpTransport,signal?:AbortSignal):Exchange {
 let session:string|undefined,version=VERSION
 return async(method,params={},notify=false)=>{
  const {url,host,address,family}=await resolveMcpEndpoint(config.endpoint!)
  const id=randomUUID(),body=JSON.stringify({jsonrpc:'2.0',...(notify?{}:{id}),method,params})
  check(Buffer.byteLength(body)<=LIMIT,'mcp_request_too_large')
  const result=await new Promise<any>((resolve,reject)=>{
   if(signal?.aborted)return reject(Error('mcp_cancelled'))
   const headers:Record<string,string>={'content-type':'application/json',accept:'application/json, text/event-stream','content-length':String(Buffer.byteLength(body))}
   if(method!=='initialize')headers['mcp-protocol-version']=version
   if(session)headers['mcp-session-id']=session
   if(config.credential)headers.authorization='Bearer '+config.credential
  // Official GitHub remote MCP is deliberately restricted to read-only repo/issue/PR tools.
  if(host==='api.githubcopilot.com'){headers['X-MCP-Readonly']='true';headers['X-MCP-Toolsets']='repos,issues,pull_requests'}
   const request=(url.protocol==='https:'?https:http)({protocol:url.protocol,hostname:host,port:url.port||undefined,path:url.pathname,method:'POST',headers,agent:false,lookup:(_host,_options,callback)=>callback(null,address,family),...(url.protocol==='https:'?{servername:isIP(host)?undefined:host,rejectUnauthorized:true}:{}),family},res=>{
    const status=res.statusCode||0
    if(status<200||status>=300){res.destroy();reject(Error('mcp_http_'+status));return}
    const sid=res.headers['mcp-session-id']
    if(typeof sid==='string'){if(!/^[\x21-\x7e]{1,256}$/.test(sid)){res.destroy();reject(Error('mcp_session_invalid'));return}session=sid}
    if(notify){res.resume();resolve(undefined);return}
    let size=0,buffer=''
    const sse=String(res.headers['content-type']).includes('text/event-stream')
    res.setEncoding('utf8')
    const receive=(text:string)=>{const msg=JSON.parse(text);if(msg.jsonrpc!=='2.0'||msg.id!==id)return false;if(msg.error)throw Error('mcp_remote_error');if(!Object.hasOwn(msg,'result'))throw Error('mcp_protocol_invalid');resolve(msg.result);return true}
    res.on('data',(part:string)=>{try{size+=Buffer.byteLength(part);if(size>LIMIT)throw Error('mcp_response_too_large');buffer+=part;if(sse){let m:RegExpExecArray|null;while((m=/\r?\n\r?\n/.exec(buffer))){const data=buffer.slice(0,m.index).split(/\r?\n/).filter(x=>x.startsWith('data:')).map(x=>x.slice(5).trimStart()).join('\n');buffer=buffer.slice(m.index+m[0].length);if(data&&receive(data)){res.destroy();break}}}}catch(e){res.destroy();reject(e)}})
    res.on('end',()=>{try{if(!sse&&receive(buffer))return;reject(Error('mcp_protocol_invalid'))}catch(e){reject(e)}})
    res.on('error',reject)
   })
   const abort=()=>request.destroy(Error('mcp_cancelled'))
   const timer=setTimeout(()=>request.destroy(Error('mcp_timeout')),timeout())
   request.on('error',reject);request.on('close',()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort)})
   signal?.addEventListener('abort',abort,{once:true});request.end(body)
  })
  if(method==='initialize')version=result?.protocolVersion
  return result
 }
}
async function stdioSession<T>(config:McpTransport,signal:AbortSignal|undefined,work:(send:Exchange)=>Promise<T>) {
 const args=JSON.parse(config.args||'[]') as string[],command=allowedCommand(config.command_id!,args)
 const child=spawn(command,args,{shell:false,cwd:'/tmp',env:{PATH:'/usr/local/bin:/usr/bin:/bin',HOME:'/tmp',LANG:'C.UTF-8'},stdio:['pipe','pipe','pipe']})
 child.stderr.resume();child.stdin.on('error',()=>{});child.on('error',()=>{})
 let buffer='',pending:((msg:any)=>void)|undefined,broken:((e:Error)=>void)|undefined
 child.stdout.setEncoding('utf8')
 child.stdout.on('data',(part:string)=>{buffer+=part;if(Buffer.byteLength(buffer)>LIMIT){broken?.(Error('mcp_response_too_large'));child.kill('SIGKILL');return}let line:number;while((line=buffer.indexOf('\n'))>=0){const data=buffer.slice(0,line);buffer=buffer.slice(line+1);try{if(data.trim())pending?.(JSON.parse(data))}catch{broken?.(Error('mcp_protocol_invalid'))}}})
 child.on('exit',()=>broken?.(Error('mcp_stdio_exited')))
 const send:Exchange=async(method,params={},notify=false)=>{
  const id=randomUUID(),body=JSON.stringify({jsonrpc:'2.0',...(notify?{}:{id}),method,params})+'\n'
  check(Buffer.byteLength(body)<=LIMIT,'mcp_request_too_large')
  if(signal?.aborted)fail('mcp_cancelled')
  if(notify){child.stdin.write(body);return}
  return new Promise((resolve,reject)=>{
   const close=(error?:Error,result?:unknown)=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);pending=undefined;broken=undefined;error?reject(error):resolve(result)}
   const abort=()=>close(Error('mcp_cancelled')),timer=setTimeout(()=>close(Error('mcp_timeout')),timeout())
   signal?.addEventListener('abort',abort,{once:true});broken=e=>close(e)
   pending=msg=>{if(msg.id===id){if(msg.jsonrpc!=='2.0'||msg.error||!Object.hasOwn(msg,'result'))close(Error('mcp_protocol_invalid'));else close(undefined,msg.result)}}
   child.stdin.write(body)
  })
 }
 try{return await work(send)}finally{child.kill('SIGTERM');setTimeout(()=>child.kill('SIGKILL'),1000).unref()}
}
async function session<T>(config:McpTransport,signal:AbortSignal|undefined,work:(send:Exchange)=>Promise<T>) {
 const run=async(send:Exchange)=>{const init=await send('initialize',{protocolVersion:VERSION,capabilities:{},clientInfo:{name:'nexus-ai-company',version:'3.0'}});check(versions.has(init?.protocolVersion)&&init?.capabilities?.tools,'mcp_initialization_invalid');await send('notifications/initialized',{},true);return work(send)}
 return config.transport==='stdio'?stdioSession(config,signal,run):run(httpExchange(config,signal))
}
export function validSchema(schema:unknown,value:unknown,depth=0):boolean {
 if(depth>12||!schema||typeof schema!=='object'||Array.isArray(schema))return false
 const s=schema as Record<string,any>
 const supported=new Set(['type','title','description','properties','required','additionalProperties','items','enum','const','minimum','maximum','minLength','maxLength','minItems','maxItems','default','$schema'])
 // GitHub uses this annotation for request-routing metadata. It is not a
 // validation constraint and is never used to construct HTTP headers here.
 if(Object.hasOwn(s,'x-mcp-header')&&(typeof s['x-mcp-header']!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(s['x-mcp-header'])))return false
 if(Object.keys(s).some(k=>k!=='x-mcp-header'&&!supported.has(k)))return false
 if(s.enum&&!s.enum.some((x:unknown)=>JSON.stringify(x)===JSON.stringify(value)))return false
 if(Object.hasOwn(s,'const')&&JSON.stringify(s.const)!==JSON.stringify(value))return false
 if(s.type==='object'){
  if(!value||typeof value!=='object'||Array.isArray(value))return false
  const v=value as Record<string,unknown>,p=s.properties||{}
  return (!s.required||s.required.every((k:string)=>Object.hasOwn(v,k)))&&Object.entries(v).every(([k,x])=>Object.hasOwn(p,k)?validSchema(p[k],x,depth+1):s.additionalProperties===false?false:typeof s.additionalProperties==='object'?validSchema(s.additionalProperties,x,depth+1):true)
 }
 if(s.type==='array')return Array.isArray(value)&&value.length>=(s.minItems??0)&&value.length<=(s.maxItems??1000)&&value.every(x=>validSchema(s.items,x,depth+1))
 if(s.type==='string')return typeof value==='string'&&value.length>=(s.minLength??0)&&value.length<=(s.maxLength??LIMIT)
 if(s.type==='number'||s.type==='integer')return typeof value==='number'&&Number.isFinite(value)&&(s.type!=='integer'||Number.isInteger(value))&&value>=(s.minimum??-Infinity)&&value<=(s.maximum??Infinity)
 if(s.type==='boolean')return typeof value==='boolean'
 return s.type==='null'&&value===null
}
export async function discoverMcp(config:McpTransport,signal?:AbortSignal):Promise<McpTool[]> {
 return session(config,signal,async send=>{
  const tools:McpTool[]=[],seen=new Set<string>();let cursor:string|undefined
  for(let i=0;i<20;i++){
   const page=await send('tools/list',cursor?{cursor}:{})
   check(Array.isArray(page?.tools)&&tools.length+page.tools.length<=200,'mcp_tools_invalid')
   for(const t of page.tools){check(typeof t.name==='string'&&/^[a-zA-Z0-9_.-]{1,128}$/.test(t.name)&&t.inputSchema?.type==='object'&&Buffer.byteLength(JSON.stringify(t))<=32768&&!tools.some(x=>x.name===t.name),'mcp_schema_invalid');tools.push(t)}
   cursor=page.nextCursor;if(!cursor)return tools
   check(typeof cursor==='string'&&!seen.has(cursor),'mcp_cursor_invalid');seen.add(cursor)
  }
  return fail('mcp_page_limit')
 })
}
export async function invokeMcp(config:McpTransport,name:string,args:Record<string,unknown>,outputSchema:unknown,signal?:AbortSignal) {
 return session(config,signal,async send=>{
  const result=await send('tools/call',{name,arguments:args})
  check(result&&typeof result==='object'&&Array.isArray(result.content)&&Buffer.byteLength(JSON.stringify(result))<=LIMIT,'mcp_result_invalid')
  if(outputSchema&&!result.isError)check(validSchema(outputSchema,result.structuredContent),'mcp_tool_output_invalid')
  return {untrusted:true,result}
 })
}
