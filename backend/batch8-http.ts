import { request as http } from 'node:http'
import { request as https } from 'node:https'
import { isIP } from 'node:net'
import { resolveMcpEndpoint } from './mcp-transport.ts'
import { requireAccess } from './db.ts'

/** DNS resolution and connection use the same vetted address; redirects are never followed. */
export async function externalJson(endpoint:string, hosts:string, method:string, token:string, body?:unknown, signal?:AbortSignal, headers:Record<string,string>={}, timeout=15000) {
 const {url,host,address,family}=await resolveMcpEndpoint(endpoint,hosts,true)
 const data=body===undefined?undefined:typeof body==='string'?body:JSON.stringify(body)
 requireAccess(!data||Buffer.byteLength(data)<=65536,'external_request_limit',413)
 const abort=AbortSignal.any([signal||new AbortController().signal,AbortSignal.timeout(timeout)])
 return new Promise<any>((resolve,reject)=>{
  if(abort.aborted)return reject(Error('external_cancelled'))
  const req=(url.protocol==='https:'?https:http)({hostname:host,port:url.port||undefined,path:url.pathname+url.search,method,agent:false,family,lookup:(_h,_o,cb)=>cb(null,address,family),
   ...(url.protocol==='https:'?{servername:isIP(host)?undefined:host,rejectUnauthorized:true}:{}),
   headers:{accept:'application/json',...(token?{authorization:'Bearer '+token}:{}),...(data?{'content-type':'application/json','content-length':String(Buffer.byteLength(data))}:{}),...headers},signal:abort},res=>{
   const status=res.statusCode||0
   if(status<200||status>=300){res.destroy();return reject(Error('external_http_'+status))}
   let size=0;const chunks:Buffer[]=[]
   res.on('data',(chunk:Buffer)=>{size+=chunk.length;if(size>1_048_576){res.destroy(Error('external_response_limit'));return}chunks.push(chunk)})
   res.on('error',reject);res.on('aborted',()=>reject(Error('external_aborted')))
   res.on('end',()=>{try{resolve(size?JSON.parse(Buffer.concat(chunks).toString()):{})}catch{reject(Error('external_invalid_json'))}})
  })
  req.on('error',reject);req.end(data)
 })
}
