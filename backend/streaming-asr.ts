import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import type { Server } from 'node:http'
import { WebSocketServer } from 'ws'
import { authenticate, membership } from './accounts.ts'
import { requireAccess, scope, type Store } from './db.ts'

export function attachStreamingAsr(server:Server, db:Store, origin:string, prefix:string) {
  const python=process.env.NEXUS_SHERPA_PYTHON, model=process.env.NEXUS_SHERPA_MODEL
  if(!python||!model){server.on('upgrade',(req,socket)=>{if(req.url==='/api/voice/stream')socket.destroy()});return {close() {}}}
  const wss=new WebSocketServer({noServer:true,maxPayload:16384,perMessageDeflate:false})
  const active=new Set<string>()
  server.on('upgrade',(req,socket,head)=>{
    if(req.url!=='/api/voice/stream')return
    if(req.headers.origin!==origin||req.headers.host!==new URL(origin).host||wss.clients.size>=4){socket.destroy();return}
    const cookie=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(prefix+'='))?.slice(prefix.length+1)||''
    if(!cookie){socket.destroy();return}
    wss.handleUpgrade(req,socket,head,ws=>{
      let child:ReturnType<typeof spawn>|undefined, key='', closed=false, ready=false, finishing=false, total=0, busy=false
      let authorize:(()=>Promise<unknown>)|undefined
      let output=Promise.resolve()
      const close=()=>{if(closed)return;closed=true;clearTimeout(timer);clearInterval(recheck);if(key)active.delete(key);child?.kill('SIGKILL');ws.terminate()}
      const timer=setTimeout(close,85000)
      const recheck=setInterval(()=>{if(authorize)void authorize().catch(close)},2000)
      const send=(value:object)=>{if(!closed&&ws.readyState===1)ws.send(JSON.stringify(value))}
      ws.on('close',close);ws.on('error',close)
      ws.on('message',async(raw,binary)=>{
        if(closed)return
        try{
          if(!child){
            if(busy||binary)throw Error('invalid');busy=true
            const {id,office,uid}=JSON.parse(raw.toString())
            requireAccess(typeof id==='string'&&/^[0-9a-f-]{36}$/i.test(id)&&typeof office==='string'&&/^[a-z0-9-]{1,24}$/.test(office)&&Number.isSafeInteger(uid)&&uid>0)
            authorize=()=>db.tx(async q=>{
              const u=await authenticate(q,cookie,Date.now())
              requireAccess(u.id===uid);await scope(q,uid,office);await membership(q,uid,office,u.strong)
              const [s]=await q("SELECT id FROM nexus_voice_sessions WHERE id=$1 AND office=$2 AND uid=$3 AND status='connected' AND language='en-US'",[id,office,uid]);requireAccess(s)
            })
            await authorize();if(closed)return
            if(active.has(id))throw Error('busy');key=id;active.add(key)
            child=spawn(python,['-u','scripts/streaming-asr.py',model],{stdio:['pipe','pipe','ignore'],shell:false})
            child.on('error',close);child.stdin!.on('error',close);child.on('exit',()=>{if(!finishing)close()})
            const lines=createInterface({input:child.stdout!})
            lines.on('line',line=>{output=output.then(async()=>{if(closed)return;const msg=JSON.parse(line);await authorize!();if(msg.type==='ready')ready=true;send(msg);if(msg.type==='final')ws.close()}).catch(close)})
            return
          }
          if(!ready||finishing)throw Error('invalid')
          const data=Buffer.isBuffer(raw)?raw:Buffer.from(raw as ArrayBuffer)
          if(!binary){if(data.toString()!=='finish')throw Error('invalid');finishing=true}
          else {total+=data.length;if(data.length%2||total>1936384)throw Error('limit')}
          const frame=Buffer.alloc(4);frame.writeUInt32LE(binary?data.length:0)
          if(child.stdin!.writableLength>65536)throw Error('backpressure')
          child.stdin!.write(binary?Buffer.concat([frame,data]):frame)
        }catch{close()}
      })
    })
  })
  return {close(){for(const ws of wss.clients)ws.terminate();wss.close()}}
}
