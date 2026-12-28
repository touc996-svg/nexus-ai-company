import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash,generateKeyPairSync,randomBytes,sign} from 'node:crypto'
import {openStore,scope} from '../backend/db.ts'
import {accounts,authenticate,hasRecentStepUp} from '../backend/accounts.ts'
import {vault} from '../backend/security.ts'
import {passkeyLogin,passkeys} from '../backend/passkeys.ts'

test('discoverable WebAuthn login and administrative reauthentication verify a real P-256 signature without TOTP, reject replay and wrong origin',async()=>{
 const db=await openStore(undefined,':memory:'),box=vault(randomBytes(32)),a=accounts(db,box)
 const origin='https://nexus.example.test',login=passkeyLogin(db,origin),admin=passkeys(db,origin)
 let now=Date.now()
 const {publicKey,privateKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'})
 const jwk=publicKey.export({format:'jwk'}),credentialId=randomBytes(32).toString('base64url')
 // Canonical CBOR COSE EC2 / ES256 key: {1:2,3:-7,-1:1,-2:x,-3:y}.
 const cose=Buffer.concat([Buffer.from('a5010203262001215820','hex'),Buffer.from(jwk.x!,'base64url'),Buffer.from('225820','hex'),Buffer.from(jwk.y!,'base64url')]).toString('base64url')
 const hash=(b:Buffer|string)=>createHash('sha256').update(b).digest()
 let counter=0
 function assertion(challenge:string,uid:number,from=origin){
  const client=Buffer.from(JSON.stringify({type:'webauthn.get',challenge,origin:from,crossOrigin:false}))
  const data=Buffer.alloc(37);hash('nexus.example.test').copy(data);data[32]=0x05;data.writeUInt32BE(++counter,33)
  const signature=sign('sha256',Buffer.concat([data,hash(client)]),privateKey)
  return {id:credentialId,rawId:credentialId,type:'public-key',response:{clientDataJSON:client.toString('base64url'),authenticatorData:data.toString('base64url'),signature:signature.toString('base64url'),userHandle:Buffer.from(String(uid)).toString('base64url')},clientExtensionResults:{}}
 }
 try{
  const uid=await db.tx(async q=>{
   const [p]=await q("INSERT INTO people(login,display_box,password_hash) VALUES($1,$2,'fixture-hash') RETURNING id",['passkey-login-user',box.seal('name:passkey-login-user','Passkey user')])
   await scope(q,p.id)
   await q('INSERT INTO nexus_passkeys(credential_id,uid,public_key,counter,transports,created_at) VALUES($1,$2,$3,0,$4,$5)',[credentialId,p.id,cose,'[]',now])
   return Number(p.id)
  })
  const options=await login('','',now,{op:'loginOptions'})
  const challenge=(options.body as any).challenge
  assert.deepEqual((options.body as any).allowCredentials,[])
  const forged={op:'loginVerify',response:assertion(challenge,uid,'https://attacker.test')}
  await assert.rejects(login('',options.flowCookie,now,forged),/passkey_invalid/)
  await assert.rejects(login('',options.flowCookie,now,{op:'loginVerify',response:assertion(challenge,uid)}),/passkey_invalid/)
  const opts=await login('','',now,{op:'loginOptions'})
  const request={op:'loginVerify',response:assertion((opts.body as any).challenge,uid),remember:true}
  const race=await Promise.allSettled([login('',opts.flowCookie,now,request),login('',opts.flowCookie,now,request)])
  assert.equal(race.filter(r=>r.status==='fulfilled').length,1)
  const valid=race.find(r=>r.status==='fulfilled') as PromiseFulfilledResult<any>
  const cookie=valid.value.sessionCookie
  assert.ok(cookie);assert.equal(valid.value.remember,true)
  const info=await a.info(cookie,now) as any;assert.equal(info.strong,true);assert.equal(info.passkey,true)
  const born=(await db.tx(q=>authenticate(q,cookie,now))).issued
  now+=600001
  assert.equal(await db.tx(async q=>hasRecentStepUp(await authenticate(q,cookie,now),now)),false)
  const step=await admin(cookie,uid,now,{op:'authenticateOptions'}) as any
  const next=await admin(cookie,uid,now,{op:'authenticateVerify',response:assertion(step.challenge,uid)}) as any
  assert.notEqual(next.sessionCookie,cookie);await assert.rejects(a.info(cookie,now),/signin/)
  const user=await db.tx(q=>authenticate(q,next.sessionCookie,now))
  assert.equal(user.issued,born);assert.equal(hasRecentStepUp(user,now),true)
  const expired=await login('','',now,{op:'loginOptions'})
  now+=300001
  await assert.rejects(login('',expired.flowCookie,now,{op:'loginVerify',response:assertion((expired.body as any).challenge,uid)}),/passkey_invalid/)
  await db.tx(q=>q('UPDATE people SET disabled=true WHERE id=$1',[uid]))
  const disabled=await login('','',now,{op:'loginOptions'})
  await assert.rejects(login('',disabled.flowCookie,now,{op:'loginVerify',response:assertion((disabled.body as any).challenge,uid)}),/passkey_invalid/)
  await assert.rejects(a.info(next.sessionCookie,now),/signin/)
 }finally{await db.close()}
})
