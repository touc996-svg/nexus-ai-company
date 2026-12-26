import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {issue} from '../backend/accounts.ts'
test('studio HTTP and Synapse HTTP use shared authentication, origin and tenant barriers; compiled bundle exposes both workspaces',async()=>{
 process.env.NODE_ENV='test'
 const {config}=await import('../backend/config.ts'),{application}=await import('../server.ts')
 const settings=config({NODE_ENV:'test',NEXUS_KEY:randomBytes(32).toString('hex'),NEXUS_DATA:':memory:',PORT:'31969',NEXUS_WORKERS:'off'})
 const app=await application(settings)
 try{
  await new Promise<void>((resolve,reject)=>{app.server.once('error',reject);app.server.listen(settings.port,'127.0.0.1',resolve)})
  const owner=await app.db.tx(async q=>{
   const [p]=await q("INSERT INTO people(login,display_box,password_hash) VALUES($1,'box','hash') RETURNING id",[randomUUID()])
   const office='studio-http'
   await q('INSERT INTO organizations(id) VALUES($1)',[office])
   await q("INSERT INTO members(office,uid,role,active) VALUES($1,$2,'manager',true)",[office,p.id])
   return {uid:Number(p.id),office,cookie:await issue(q,p.id,'',Date.now(),true)}
  })
  const headers={'x-nexus':'hub','x-nexus-account':String(owner.uid),'x-nexus-office':owner.office,'content-type':'application/json',cookie:'nexusLocal='+owner.cookie,origin:settings.origin}
  for(const [path,body] of [['creative',{op:'list'}],['synapse',{op:'status'}]] as const){
   const send=(override:Record<string,string>={})=>fetch(settings.origin+'/api/'+path,{method:'POST',headers:{...headers,...override},body:JSON.stringify(body)})
   assert.equal((await send({origin:'https://invalid.example'})).status,403)
   assert.equal((await send({cookie:''})).status,401)
   assert.equal((await send({'x-nexus-office':'unauthorized'})).status,403)
   const good=await send();assert.equal(good.status,200,await good.clone().text())
  }
  const bundle=await (await fetch(settings.origin+'/main.js')).text()
  assert.match(bundle,/Knowledge search & evidence/)
  assert.match(bundle,/Document Studio/i)
 }finally{await app.close()}
})
