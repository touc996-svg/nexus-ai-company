import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {openStore,type Store} from '../backend/db.ts'
import {vault} from '../backend/security.ts'
import {issue} from '../backend/accounts.ts'
import {omega} from '../backend/omega.ts'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

test('reviewed tenant workspace branding is scoped, versioned, persisted and never falls back to revoked appearance',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'nexus-brand-')),box=vault(randomBytes(32))
 let db:Store=await openStore(undefined,dir)
 try{
  async function member(office:string,strong=true,role='manager'){
   const login=randomUUID()
   return db.tx(async q=>{
    const [p]=await q("INSERT INTO people(login,display_box,password_hash) VALUES($1,$2,'hash') RETURNING id",[login,box.seal('name:'+login,'Fixture')])
    await q('INSERT INTO organizations(id) VALUES($1) ON CONFLICT DO NOTHING',[office])
    await q('INSERT INTO members(office,uid,role,active) VALUES($1,$2,$3,true)',[office,p.id,role])
    return {office,uid:Number(p.id),cookie:await issue(q,p.id,'',Date.now(),strong)}
   })
  }
  const a=await member('brand-a'),b=await member('brand-b'),weak=await member(a.office,false),employee=await member(a.office,true,'employee')
  const call=(p:typeof a,body:object)=>omega(db,box,{provider:'none',model:'',url:''})(p.cookie,p.uid,p.office,Date.now(),body)
  const create=(displayName:string,accent='violet')=>({op:'create',name:'Appearance',document:{kind:'brand',input:{displayName,accent}}})
  await assert.rejects(call(weak,create('Weak')))
  await assert.rejects(call(employee,create('Employee')))
  await assert.rejects(call(a,create('<script>')), /omega_invalid_input/)
  await assert.rejects(call(a,create('Invalid','url(https://example.org)')), /omega_invalid_input/)
  const first=await call(a,create('North division'))
  assert.equal(first.status,'draft')
  assert.equal((await call(a,{op:'list'})).brand,null)
  await assert.rejects(call(a,{op:'publish',id:first.id}),/omega_publish_state/)
  await assert.rejects(call(b,{op:'get',id:first.id}),/omega_artifact_missing/)
  await call(a,{op:'review',id:first.id});await call(a,{op:'publish',id:first.id})
  assert.deepEqual((await call(a,{op:'list'})).brand,{displayName:'North division',accent:'violet'})
  assert.equal((await call(b,{op:'list'})).brand,null)
  const next=await call(a,{...create('South division','emerald'),previous:first.id})
  assert.equal(next.revision,2)
  await call(a,{op:'review',id:next.id});await call(a,{op:'publish',id:next.id})
  await db.close();db=await openStore(undefined,dir)
  assert.equal((await call(a,{op:'list'})).brand.displayName,'South division')
  await call(a,{op:'revoke',id:next.id})
  assert.equal((await call(a,{op:'list'})).brand,null)
  assert.equal((await call(a,{op:'get',id:first.id})).status,'published')
 }finally{await db.close();rmSync(dir,{recursive:true,force:true})}
})
