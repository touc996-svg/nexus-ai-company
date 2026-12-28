import {test} from 'node:test'
import assert from 'node:assert/strict'
import {observeReauthentication} from '../app/reauth'
test('only explicit same-origin authorization denials prompt, and no operation is replayed',async()=>{
 const origin='https://nexus.example.test'
 let calls=0
 const notified:string[]=[]
 const fetcher:typeof fetch=async()=>{calls++;return new Response(JSON.stringify({error:'reauth'}),{status:403})}
 const request=observeReauthentication(fetcher,uid=>notified.push(uid),origin)
 const init={method:'POST',headers:{'X-Nexus-Account':'17'},body:'{"op":"run"}'}
 const response=await request('/api/batch8',init)
 assert.equal(response.status,403);assert.deepEqual(await response.json(),{error:'reauth'})
 assert.equal(calls,1);assert.deepEqual(notified,['17'])
 await request('https://other.example.test/api/batch8',init)
 await request('/api/batch8',{method:'POST'})
 assert.equal(calls,3);assert.deepEqual(notified,['17'])
 const denied=observeReauthentication(async()=>new Response('{"error":"forbidden"}',{status:403}),uid=>notified.push(uid),origin)
 await denied('/api/batch8',init)
 assert.deepEqual(notified,['17'])
})
