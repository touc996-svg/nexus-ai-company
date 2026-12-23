import {performance} from 'node:perf_hooks'
import {once} from 'node:events'
import {randomBytes,randomUUID} from 'node:crypto'
import {mkdir,writeFile} from 'node:fs/promises'
import {config} from '../backend/config.ts'
import {openStore,scope} from '../backend/db.ts'
import {vault,digest,token} from '../backend/security.ts'
process.env.NODE_ENV='test'
const {application}=await import('../server.ts')
const count=Number(process.env.LOAD_USERS||1200),concurrency=Number(process.env.LOAD_CONCURRENCY||30)
if(!Number.isInteger(count)||count<1||count>10000||!Number.isInteger(concurrency)||concurrency<1||concurrency>100)throw Error('Invalid load dimensions')
const dbURL=process.env.LOAD_POSTGRES,key=randomBytes(32).toString('hex'),box=vault(Buffer.from(key,'hex'))
const db=await openStore(dbURL,':memory:',true)
await db.tx(async q=>{if((await q('SELECT id FROM people LIMIT 1')).length)throw Error('Capacity tests require an empty disposable database')});await db.close()
const options=config({NODE_ENV:'test',NEXUS_DATA:':memory:',DATABASE_URL:dbURL,NEXUS_KEY:key,PORT:'31954',NEXUS_WORKERS:'off'})
const app=await application(options)
const users:{id:number;cookie:string}[]=[],now=Date.now()
try{
 await app.db.tx(async q=>{
  for(let i=0;i<count;i++){
   const login='load-'+i,cookie=token()
   const [u]=await q('INSERT INTO people(login,display_box,oidc_id) VALUES($1,$2,$3) RETURNING id',[login,box.seal('name:'+login,login),'load:'+i])
   users.push({id:u.id,cookie})
   await q("INSERT INTO members(office,uid,role) VALUES('hospital',$1,'employee')",[u.id])
   await q('INSERT INTO sessions(digest,uid,issued,touched,strong) VALUES($1,$2,$3,$3,true)',[digest(cookie),u.id,now])
   await scope(q,u.id)
   await q("INSERT INTO connections(office,uid) VALUES('hospital',$1)",[u.id])
   await scope(q,u.id,'hospital')
   const id='NX-'+randomUUID().slice(0,16),slot=now+(i+1)*3600000
   const b={id,pid:'hospital',who:u.id,service:0,slot,due:slot+3600000,stage:'confirmed',assignee:u.id,events:[]}
   await q("INSERT INTO bookings(id,office,customer,assignee,slot,active,payload) VALUES($1,'hospital',$2,$2,$3,true,$4)",[id,u.id,slot,box.seal('job:'+id,b)])
  }
 })
 app.server.listen(options.port,'127.0.0.1');await once(app.server,'listening')
 let cursor=0,errors=0;const duration:number[]=[],start=performance.now()
 await Promise.all(Array.from({length:concurrency},async()=>{while(cursor<count){const user=users[cursor++],at=performance.now();try{const r=await fetch(options.origin+'/api/hub',{headers:{cookie:'nexusLocal='+user.cookie,'X-Nexus-Account':String(user.id),'X-Nexus-Office':'hospital'}});const b=await r.json();if(!r.ok||b.data.orders.length!==1||b.data.orders[0].assignee!==user.id)errors++}catch{errors++}finally{duration.push(performance.now()-at)}}}))
 const elapsed=performance.now()-start;duration.sort((a,b)=>a-b)
 const report={employees:count,concurrency,requests:duration.length,errors,database:dbURL?'PostgreSQL':'PGlite',elapsed_ms:Math.round(elapsed),p50_ms:Math.round(duration[Math.floor(duration.length*.5)]),p95_ms:Math.round(duration[Math.min(duration.length-1,Math.floor(duration.length*.95))]),requests_per_second:Number((count*1000/elapsed).toFixed(2)),scope:'Authenticated assigned-booking reads in one organization. Excludes LLMs, voice and provider latency.',measured_at:new Date().toISOString()}
 await mkdir('reports',{recursive:true});await writeFile('reports/capacity.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));if(errors)process.exitCode=1
}finally{await app.close()}
