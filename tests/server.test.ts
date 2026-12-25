import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { config } from '../backend/config.ts'
import { openStore, scope } from '../backend/db.ts'
import { limiter, vault } from '../backend/security.ts'
import { invite } from '../backend/accounts.ts'
import { disableAccount } from '../backend/administration.ts'
import { intelligence } from '../backend/intelligence.ts'
import { assistant } from '../backend/ai.ts'
import { enterprise } from '../backend/enterprise.ts'
import { readFileSync } from 'node:fs'
import { extractDocumentText } from '../backend/document-extraction.ts'
import { graphRelatedSourceIds } from '../backend/graph.ts'
import { day, instant } from '../lib/hub.ts'
process.env.NODE_ENV = 'test'
const { application } = await import('../server.ts')

function testPdf(text: string) {
  const stream = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = [0]
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(pdf))
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`
  }

  const xref = Buffer.byteLength(pdf)
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  pdf += offsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return Buffer.from(pdf)
}
test('PDF and plain-text uploads extract bounded content and encrypt retained source data',async()=>{
  const pdf=testPdf('Confidential equipment policy text.')
  assert.match((await extractDocumentText('application/pdf',pdf))||'',/Confidential equipment policy text/)
  assert.equal(await extractDocumentText('text/plain',Buffer.from('Plain text')),'Plain text')
  await assert.rejects(()=>extractDocumentText('application/pdf',Buffer.from('not a pdf')),/document_invalid/)
  await assert.rejects(()=>extractDocumentText('application/json',Buffer.from('{broken')),/document_invalid/)
  await assert.rejects(()=>extractDocumentText('application/vnd.openxmlformats-officedocument.wordprocessingml.document',Buffer.from('not a DOCX')),/document_invalid/)
})
const dbURL = process.env.TEST_POSTGRES
if (dbURL) {
  const boot = await openStore(dbURL, ':memory:', true)
  await boot.close()
}
let now = Date.now()
const opts = config({
  NODE_ENV: 'test',
  PORT: '31952',
  NEXUS_DATA: ':memory:',
  NEXUS_KEY: randomBytes(32).toString('hex'),
  DATABASE_URL: dbURL,
  REDIS_URL: process.env.TEST_REDIS,
})
const { db, server, close } = await application(opts, () => now)
server.listen(opts.port, '127.0.0.1')
await once(server, 'listening')
after(close)
class Client {
  cookie = ''
  uid = 0
  office = ''
  name = ''
  password = randomBytes(20).toString('hex')
  async request(path: string, data?: object, origin = opts.origin) {
    const res = await fetch(opts.origin + path, {
      method: data ? 'POST' : 'GET',
      headers: {
        cookie: this.cookie,
        'x-nexus': 'hub',
        'content-type': 'application/json',
        'x-nexus-account': String(this.uid),
        'x-nexus-office': this.office,
        origin,
      },
      body: data ? JSON.stringify(data) : undefined,
    })
    const next = res.headers.get('set-cookie')
    if (next) this.cookie = next.split(';')[0]
    return { status: res.status, body: (await res.json()) as any }
  }
  account(x: object) {
    return this.request('/api/account', x)
  }
  async register(login: string) {
    this.name = login
    assert.equal(
      (await this.account({ op: 'register', login, name: 'Test ' + login, password: this.password }))
        .status,
      200,
    )
    this.uid = (await this.request('/api/session')).body.user.id
    return this
  }
  async mfa() {
    return this.account({op:'stepUp',password:this.password})
  }
  async read() {
    const r = await this.request('/api/hub')
    assert.equal(r.status, 200, JSON.stringify(r.body.error))
    return r.body.data
  }
  async change(command: object, rev?: number) {
    return this.request('/api/hub', { command, revision: rev ?? (await this.read()).revision })
  }
  async staff(office: string, role: 'manager' | 'employee') {
    const code = await db.tx((q) => invite(q, office, role, this.name, now))
    assert.equal((await this.account({ op: 'join', code })).body.error, 'mfa_required')
    assert.equal((await this.mfa()).status, 200)
    assert.equal((await this.account({ op: 'join', code })).status, 200)
    assert.equal((await this.account({ op: 'join', code })).status, 403)
    this.office = office
    return this
  }
}
test('serve static app and block unauthenticated API, local state and wrong origins', async () => {
  for (const path of ['/', '/main.js', '/garage.png', '/globals.css']) {
    const r = await fetch(opts.origin + path)
    assert.equal(r.status, 200)
    await r.arrayBuffer()
  }
  const anon = new Client()
  assert.equal((await anon.request('/.nexus/key')).status, 404)
  assert.equal((await anon.request('/api/hub')).status, 401)
  assert.equal(
    (await anon.request('/api/account', { op: 'logout' }, 'https://example.org')).status,
    403,
  )
  assert.equal(
    (
      await anon.account({
        op: 'register',
        login: 'root',
        name: 'Root',
        password: anon.password,
        role: 'manager',
      })
    ).status,
    400,
  )
})
test('workspace identity is tied to the login, and a stale revision cannot overwrite an update', async () => {
  const a = await new Client().register('isolation')
  const before = await a.read()
  assert.equal(before.orders.length, 0)
  assert.equal((await a.change({ op: 'preferences', sms: true, email: false })).status, 200)
  assert.equal((await a.read()).me.sms, true)
  assert.equal((await a.change({ op: 'read' }, before.revision)).status, 409)
  assert.equal(
    (await a.change({ op: 'switch', role: 'manager', office: 'tire', employee: 0, who: 0 })).status,
    403,
  )
  assert.equal((await a.change({ op: 'connect', pid: 'hospital' })).status, 403)
  a.uid++
  assert.equal((await a.request('/api/hub')).status, 401)
  a.uid--
  a.office = 'tire'
  assert.equal((await a.request('/api/hub')).status, 403)
})
test('password reauthentication rotates the cookie, rejects stale sessions and expires inactive sessions', async () => {
  const client = await new Client().register('protected')
  const old = client.cookie
  assert.equal((await client.mfa()).status, 200)
  assert.notEqual(old, client.cookie)
  const previous = new Client()
  previous.cookie = old
  previous.uid = client.uid
  assert.equal((await previous.request('/api/hub')).status, 401)
  const active = client.cookie
  assert.equal((await client.account({ op: 'logout' })).status, 200)
  previous.cookie = active
  assert.equal((await previous.request('/api/hub')).status, 401)
  assert.equal(
    (await client.account({ op: 'login', login: client.name, password: client.password })).status,
    200,
  )
  assert.equal((await client.request('/api/hub')).status, 200)
  assert.equal((await client.account({op:'stepUp',password:'wrong'})).status,401)
  assert.equal((await client.mfa()).status,200)
  assert.equal((await client.request('/api/hub')).status, 200)
  now += 1800001
  assert.equal((await client.request('/api/hub')).status, 401)
})
test('remembered password login survives normal idle expiry, requires fresh administrative proof and logout revokes it', async () => {
  const client = await new Client().register('remember-device')
  assert.equal((await client.mfa()).status, 200)
  await client.account({op:'logout'})
  assert.equal((await client.account({op:'login',login:client.name,password:client.password,remember:true})).status,200)
  assert.equal((await client.request('/api/hub')).status,200)
  assert.equal((await client.request('/api/session')).body.user.strong,false)
  assert.equal((await client.mfa()).status,200)
  now += 1800001
  assert.equal((await client.request('/api/session')).body.user.id,client.uid)
  assert.equal((await client.request('/api/hub')).status,200)
  const saved=client.cookie
  await client.account({op:'logout'})
  client.cookie=saved
  assert.equal((await client.request('/api/hub')).status,401)
})
test('WebAuthn passkey ceremonies require authenticated sessions and MFA-protected, expiring challenges', async () => {
  const anonymous=new Client()
  assert.equal((await anonymous.request('/api/passkey',{op:'registerOptions'})).status,401)
  const account=await new Client().register('passkey-user')
  assert.equal((await account.request('/api/passkey',{op:'registerOptions'})).body.error,'reauth')
  assert.equal((await account.request('/api/passkey',{op:'authenticateOptions'})).body.error,'passkey_missing')
  await account.mfa()
  const options=await account.request('/api/passkey',{op:'registerOptions'})
  assert.equal(options.status,200)
  assert.equal(typeof options.body.challenge,'string')
  assert.equal(options.body.rp.id,new URL(opts.origin).hostname)
  assert.equal(options.body.authenticatorSelection.userVerification,'required')
  assert.deepEqual((await account.request('/api/passkey',{op:'list'})).body.credentials,[])
  await db.tx(async q=>{
    await scope(q,account.uid)
    await q("UPDATE nexus_passkey_challenges SET expires=$1 WHERE uid=$2 AND purpose='register'",[now-1,account.uid])
  })
  const verify=await account.request('/api/passkey',{
    op:'registerVerify',
    response:{id:'AQ',rawId:'AQ',type:'public-key',response:{clientDataJSON:'AA',attestationObject:'AA'}},
  })
  assert.equal(verify.status,400)
  assert.equal(verify.body.error,'passkey_challenge')
})
test('passkey removal requires recent step-up and cannot remove another account credential',async()=>{
  const owner=await new Client().register('passkey-revoke-owner')
  const other=await new Client().register('passkey-revoke-other')
  assert.equal((await owner.request('/api/passkey',{op:'revoke',credentialId:'fixture-owner-key'})).body.error,'reauth')
  await owner.mfa()
  await other.mfa()
  await db.tx(async q=>{
    await scope(q,owner.uid)
    await q('INSERT INTO nexus_passkeys(credential_id,uid,public_key,counter,transports,created_at) VALUES($1,$2,$3,0,$4,$5)',
      ['fixture-owner-key',owner.uid,'AQ==','[]',now])
    await scope(q,other.uid)
    await q('INSERT INTO nexus_passkeys(credential_id,uid,public_key,counter,transports,created_at) VALUES($1,$2,$3,0,$4,$5)',
      ['fixture-other-key',other.uid,'AQ==','[]',now])
  })
  assert.equal((await owner.request('/api/passkey',{op:'revoke',credentialId:'fixture-other-key'})).body.error,'passkey_unknown')
  assert.equal((await owner.request('/api/passkey',{op:'revoke',credentialId:'fixture-owner-key'})).status,200)
  const ownerList=await owner.request('/api/passkey',{op:'list'})
  const otherList=await other.request('/api/passkey',{op:'list'})
  assert.deepEqual(ownerList.body.credentials,[])
  assert.equal(otherList.body.credentials.length,1)
})
test('account disablement revokes credentials and memberships without affecting other accounts',async()=>{
  const target=await new Client().register('disable-target')
  const survivor=await new Client().register('disable-survivor')
  assert.equal((await target.mfa()).status,200)
  const disabled=await db.tx(q=>disableAccount(q,'disable-target',now))
  assert.equal(disabled,true)
  assert.equal(await db.tx(async q=>(await q("SELECT disabled FROM people WHERE login='disable-target'"))[0].disabled),true)
  assert.equal((await target.request('/api/hub')).status,401)
  assert.equal((await target.request('/api/account',{op:'login',login:'disable-target',password:target.password})).status,401)
  assert.equal((await survivor.request('/api/hub')).status,200)
  assert.equal(await db.tx(q=>disableAccount(q,'disable-target',now)),false)
})
test('one customer books, staff transfer the job and the updated ETA reaches that customer only', async () => {
  const alice = await new Client().register('alice')
  const other = await new Client().register('other')
  const manager = await (await new Client().register('manager')).staff('tire', 'manager')
  const emp = await (await new Client().register('worker')).staff('tire', 'employee')
  const second = await new Client().register('second')
  const invitation = await manager.account({
    op: 'invite',
    office: 'tire',
    login: second.name,
    role: 'employee',
  })
  assert.equal(invitation.status, 200)
  assert.equal((await other.account({ op: 'join', code: invitation.body.code })).status, 403)
  assert.equal((await second.mfa()).status, 200)
  assert.equal((await second.account({ op: 'join', code: invitation.body.code })).status, 200)
  second.office = 'tire'
  const slot = instant(day(now, 3), 10)
  for (const x of [alice, other])
    assert.equal((await x.change({ op: 'connect', pid: 'tire' })).status, 200)
  const job = { op: 'book', pid: 'tire', service: 0, slot }
  const b = await alice.change(job)
  assert.equal(b.status, 200)
  const id = b.body.id
  assert.equal((await other.change(job)).status, 409)
  assert.equal((await other.read()).orders.length, 0)
  assert.equal((await other.change({ op: 'open', id })).status, 403)
  assert.equal((await emp.read()).orders.length, 0)
  assert.equal((await manager.change({ op: 'assign', id, employee: emp.uid })).status, 200)
  assert.equal((await emp.read()).orders[0].id, id)
  assert.equal((await manager.change({ op: 'assign', id, employee: second.uid })).status, 200)
  assert.equal((await emp.read()).orders.length, 0)
  assert.equal((await emp.change({ op: 'advance', id })).status, 403)
  assert.equal((await second.change({ op: 'eta', id, at: slot + 9000000 })).status, 200)
  assert.equal((await alice.read()).orders[0].due, slot + 9000000)
  assert.deepEqual((await second.read()).orders[0].events[0].channels, [])
  const outsider = await (await new Client().register('another')).staff('clip', 'manager')
  assert.equal((await outsider.read()).orders.length, 0)
  assert.equal((await outsider.change({ op: 'open', id })).status, 403)
  assert.equal((await outsider.change({ op: 'assign', id, employee: emp.uid })).status, 403)
  await db.tx(async (q) => {
    await scope(q, outsider.uid, 'clip')
    assert.equal((await q('SELECT * FROM bookings')).length, 0)
    await scope(q, alice.uid)
    const [raw] = await q('SELECT payload FROM bookings WHERE id=$1', [id])
    assert.ok(!raw.payload.includes(id))
  })
  assert.equal((await manager.account({ op: 'revoke', uid: second.uid, office: 'tire' })).status, 200)
  assert.equal((await second.request('/api/hub')).status, 403)
  assert.equal((await manager.read()).orders[0].assignee, 0)
})
test('two concurrent customers cannot reserve the same slot', async () => {
  const x = await new Client().register('firstbooking'),
    y = await new Client().register('nextbooking')
  for (const a of [x, y]) await a.change({ op: 'connect', pid: 'fix' })
  const job = { op: 'book', pid: 'fix', slot: instant(day(now, 2), 10), service: 0 }
  const result = await Promise.all([x.change(job), y.change(job)])
  assert.deepEqual(result.map((x) => x.status).sort(), [200, 409])
})
test('explicit vision review is local, owner-scoped and encrypted without publishing knowledge',async()=>{
  const owner=await (await new Client().register('vision-owner')).staff('clip','manager')
  const other=await (await new Client().register('vision-other')).staff('clip','manager')
  const data=Buffer.concat([readFileSync('public/icon-192.png'),Buffer.alloc(12000)]).toString('base64')
  const upload=await owner.request('/api/enterprise',{op:'upload',name:'fixture.png',mime:'image/png',data})
  assert.equal(upload.status,200)
  let calls=0
  const request:typeof fetch=async(url,init)=>{
    calls++
    assert.equal(url,'http://127.0.0.1:11434/api/chat')
    assert.equal(JSON.parse(String(init?.body)).messages[1].images[0],data)
    return Response.json({message:{content:'Visible fictional icon.'}})
  }
  const box=vault(Buffer.from(opts.key!,'hex'))
  const run=enterprise(db,box,'fixture-vision',request)
  const input={op:'imageAnalyze',id:upload.body.id}
  await assert.rejects(()=>run(other.cookie.slice('nexusLocal='.length),other.uid,'clip',now,input),/upload_not_found/)
  assert.equal(calls,0)
  const result=await run(owner.cookie.slice('nexusLocal='.length),owner.uid,'clip',now,input)
  assert.ok('verification' in result && 'description' in result)
  assert.equal(result.verification,'unverified_model_output')
  assert.equal(result.description,'Visible fictional icon.')
  assert.equal(calls,1)
  await db.tx(async q=>{
    await scope(q,owner.uid,'clip')
    const [row]=await q('SELECT transcript FROM nexus_uploads WHERE id=$1',[upload.body.id])
    assert.equal(box.open('upload-transcript:'+upload.body.id,row.transcript),'Visible fictional icon.')
  })
})
test('voice assistant routes to configured small model with bounded output and lexical evidence',async()=>{
  const owner=await (await new Client().register('voice-route-owner')).staff('clip','manager')
  const knowledge=await owner.request('/api/platform',{op:'knowledge',title:'Saffron fixture',text:'Saffron reports twelve units.',audience:'staff'})
  assert.equal(knowledge.status,200)
  let calls=0
  const mock:typeof fetch=async(url,init)=>{
    calls++
    assert.equal(url,'http://127.0.0.1:11434/api/chat')
    const body=JSON.parse(String(init?.body))
    assert.equal(body.model,'qwen3:1.7b')
    assert.equal(body.think,false)
    assert.equal(body.options.num_predict,192)
    assert.match(body.messages[0].content,/one or two short spoken sentences/)
    return Response.json({message:{content:JSON.stringify({answer:'Twelve units.',citations:[knowledge.body.id],handoff:false})},prompt_eval_count:20,eval_count:10})
  }
  const run=assistant(db,vault(Buffer.from(opts.key!,'hex')),{provider:'ollama',model:'qwen3:4b',voiceModel:'qwen3:1.7b',embeddingModel:'fixture-embed',url:'http://127.0.0.1:11434/api/chat',inputPricePerMillion:0,outputPricePerMillion:0},mock)
  const result=await run(owner.cookie.slice('nexusLocal='.length),owner.uid,'clip',now,{question:'Saffron reports',language:'en',voice:true})
  assert.equal(result.mode,'ollama')
  assert.equal(result.answer,'Twelve units.')
  assert.equal(calls,1)
})
test('assistant recalls only opted-in matching, current, own workspace memories', async () => {
  const owner=await (await new Client().register('memory-owner')).staff('clip','manager')
  const coworker=await (await new Client().register('memory-coworker')).staff('clip','manager')
  const other=await (await new Client().register('memory-other')).staff('tire','manager')
  const saved=await owner.request('/api/enterprise',{op:'memoryCreate',kind:'long',content:'Pistachio reports prefer short summaries',importance:90})
  assert.equal(saved.status,200)
  assert.equal((await owner.request('/api/enterprise',{op:'memoryCreate',kind:'short',content:'Pistachio expired note',expiresAt:now-1})).status,200)
  await coworker.request('/api/enterprise',{op:'memoryCreate',kind:'long',content:'Pistachio coworker private note'})
  await other.request('/api/enterprise',{op:'memoryCreate',kind:'long',content:'Pistachio other tenant private note'})
  const question={question:'Pistachio reporting preference',language:'en'}
  const absent=await owner.request('/api/assistant',question)
  assert.deepEqual(absent.body.memories,[])
  const present=await owner.request('/api/assistant',{...question,useMemory:true})
  assert.equal(present.status,200)
  assert.deepEqual(present.body.memories.map((m:any)=>m.id),[saved.body.id])
  assert.equal((await owner.request('/api/assistant',{question:'Unrelated zebrafish',language:'en',useMemory:true})).body.memories.length,0)
  assert.ok(!(await coworker.request('/api/assistant',{...question,useMemory:true})).body.memories.some((m:any)=>m.id===saved.body.id))
  let observed:any
  const mock:typeof fetch=async (_url,init)=>{
    observed=JSON.parse(JSON.parse(String(init?.body)).input[1].content)
    return Response.json({output:[{content:[{type:'output_text',text:JSON.stringify({answer:'Saved preference: short summaries.',citations:[],handoff:false})}]}],usage:{input_tokens:30,output_tokens:12}})
  }
  const run=assistant(db,vault(Buffer.from(opts.key!,'hex')),{provider:'openai',model:'fixture',url:'https://example.invalid',key:'fixture',inputPricePerMillion:0,outputPricePerMillion:0},mock)
  const model=await run(owner.cookie.slice('nexusLocal='.length),owner.uid,'clip',now,{...question,useMemory:true})
  assert.equal(model.mode,'openai')
  assert.deepEqual(observed.facts.userSavedMemory.map((m:any)=>m.id),[saved.body.id])
  assert.equal((await owner.request('/api/enterprise',{op:'memoryDelete',id:saved.body.id})).status,200)
  assert.deepEqual((await owner.request('/api/assistant',{...question,useMemory:true})).body.memories,[])
})
test('enterprise memory, voice and tool APIs remain tenant and role scoped', async () => {
  const manager = await (await new Client().register('enterprise-manager')).staff('tire', 'manager')
  const outsider = await (await new Client().register('enterprise-outside')).staff('clip', 'manager')
  const created = await manager.request('/api/enterprise', {
    op: 'memoryCreate',
    kind: 'episodic',
    content: 'Authorized fictional preference',
    importance: 80,
  })
  assert.equal(created.status, 200)
  assert.ok(created.body.id)
  const overview = await manager.request('/api/enterprise')
  assert.equal(overview.status, 200)
  assert.equal(overview.body.memories.length, 1)
  const outsiderOverview = await outsider.request('/api/enterprise')
  assert.equal(outsiderOverview.status, 200)
  assert.equal(outsiderOverview.body.memories.length, 0)
  const mission = await manager.request('/api/intelligence', { op: 'create', objective: 'Review fictional workload risk' })
  assert.equal(mission.status, 200)
  assert.equal(mission.body.status, 'queued')
  assert.equal(mission.body.reason, 'provider_unconfigured')
  const missionOverview = await manager.request('/api/intelligence')
  assert.equal(missionOverview.status, 200)
  assert.equal(missionOverview.body.missions[0].status, 'queued')
  assert.ok(!missionOverview.body.events.some((event: any) => event.agent === 'Critic Agent'))
  const replay = await manager.request('/api/intelligence', { op: 'replay', missionId: mission.body.id })
  assert.equal(replay.status, 200)
  assert.equal(replay.body.events.length, 1)
  assert.deepEqual(replay.body.events.map((event: any) => event.sequence), [...replay.body.events.map((event: any) => event.sequence)].sort((a: number, b: number) => a - b))
  assert.deepEqual(replay.body.events.map((event: any) => event.type), ['mission.queued'])
  assert.equal((await outsider.request('/api/intelligence', { op: 'replay', missionId: mission.body.id })).status, 404)
  const live = await fetch(opts.origin + '/api/telemetry/stream?office=tire', { headers: { cookie: manager.cookie } })
  assert.equal(live.status, 200)
  assert.match(live.headers.get('content-type') || '', /text\/event-stream/)
  const reader = live.body!.getReader()
  const decoder = new TextDecoder()
  let streamed = ''
  for (let attempt = 0; attempt < 3 && !streamed.includes('event: telemetry'); attempt++) {
    const chunk = await reader.read()
    streamed += decoder.decode(chunk.value, { stream: !chunk.done })
  }
  assert.match(streamed, /event: telemetry/)
  assert.match(streamed, /"agent":/)
  assert.doesNotMatch(streamed, /"metadata":/)
  await reader.cancel()
  const deniedStream = await fetch(opts.origin + '/api/telemetry/stream?office=tire', { headers: { cookie: outsider.cookie } })
  assert.equal(deniedStream.status, 403)
  assert.equal((await manager.request('/api/intelligence', { op: 'approve', id: mission.body.id })).status, 403)
  const outsiderMemory = await outsider.request('/api/enterprise', {
    op: 'memoryCreate',
    kind: 'short',
    content: 'Another tenant memory',
  })

  assert.equal(outsiderMemory.status, 200)
  const tool = await manager.request('/api/enterprise', {
    op: 'toolPropose',
    name: 'workspace_search',
    version: '1',
    schema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'], additionalProperties: false },
    permission: 'authorized_workspace_read',
  })
  assert.equal(tool.status, 200)
  assert.equal((await manager.request('/api/enterprise', { op: 'toolRun', id: tool.body.id, input: { query: 'authorized lookup' } })).status, 404)
  assert.equal((await manager.request('/api/enterprise', { op: 'toolApprove', id: tool.body.id })).status, 200)
  const toolKnowledge = await manager.request('/api/platform', {
    op: 'knowledge',
    title: 'Authorized lookup guide',
    text: 'This tenant-approved guide explains the authorized lookup procedure.',
    audience: 'staff',
  })
  assert.equal(toolKnowledge.status, 200)
  const toolResult = await manager.request('/api/enterprise', {
    op: 'toolRun',
    id: tool.body.id,
    input: { query: 'authorized lookup procedure' },
  })
  assert.equal(toolResult.status, 200)
  assert.equal(toolResult.body.results[0].id, toolKnowledge.body.id)
  assert.equal((await outsider.request('/api/enterprise', {
    op: 'toolRun',
    id: tool.body.id,
    input: { query: 'authorized lookup' },
  })).status, 404)
  assert.equal((await outsider.request('/api/enterprise', { op: 'toolRevoke', id: tool.body.id })).status, 404)
  assert.equal((await manager.request('/api/enterprise', { op: 'toolRevoke', id: tool.body.id })).status, 200)
  assert.equal((await manager.request('/api/enterprise', { op: 'toolRun', id: tool.body.id, input: { query: 'authorized lookup' } })).status, 404)
  assert.equal((await manager.request('/api/enterprise', { op: 'toolApprove', id: tool.body.id })).status, 409)
  const voice = await manager.request('/api/enterprise', { op: 'voiceStart', language: 'en-US' })
  assert.equal(voice.status, 200)
  assert.equal(voice.body.configured, false)
  assert.equal((await manager.request('/api/enterprise', { op: 'voiceEnd', id: voice.body.id })).status, 200)
  const upload = await manager.request('/api/enterprise', {
    op: 'upload',
    name: 'chart.png',
    mime: 'image/png',
    data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB',
  })
  assert.equal(upload.status, 200)
  assert.match(upload.body.analysis, /configured local vision or speech runtime/)
  await db.tx(async (q) => {
    await scope(q, manager.uid, 'tire')
    const [stored] = await q('SELECT payload FROM nexus_uploads WHERE id=$1', [upload.body.id])
    assert.notEqual(stored.payload, 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB')
  })
  const pdfBytes = testPdf('Approved equipment policy text.')
  assert.match((await extractDocumentText('application/pdf', pdfBytes)) || '', /Approved equipment policy text/)
  const pdfUpload = await manager.request('/api/enterprise', {
    op: 'upload',
    name: 'policy.pdf',
    mime: 'application/pdf',
    data: pdfBytes.toString('base64'),
  })
  assert.equal(pdfUpload.status, 200)
  assert.match(pdfUpload.body.extractedText, /Approved equipment policy text/)
  await db.tx(async (q) => {
    await scope(q, manager.uid, 'tire')
    const [stored] = await q('SELECT payload,transcript FROM nexus_uploads WHERE id=$1', [pdfUpload.body.id])
    assert.notEqual(stored.payload, pdfBytes.toString('base64'))
    assert.ok(stored.transcript)
    assert.equal(vault(Buffer.from(opts.key!, 'hex')).open('upload-transcript:'+pdfUpload.body.id,stored.transcript),pdfUpload.body.extractedText)
  })
  const textUpload = await manager.request('/api/enterprise', {
    op: 'upload',name:'guide.txt',mime:'text/plain',data:Buffer.from('Plain-text guide content.').toString('base64'),
  })
  assert.equal(textUpload.status,200)
  assert.equal(textUpload.body.extractedText,'Plain-text guide content.')
  assert.equal((await manager.request('/api/enterprise',{
    op:'upload',name:'broken.txt',mime:'text/plain',data:'%%%not-base64%%%',
  })).status,400)
  assert.equal((await manager.request('/api/enterprise',{
    op:'upload',name:'broken.pdf',mime:'application/pdf',data:Buffer.from('not a pdf').toString('base64'),
  })).status,400)
  const graphDoc=await manager.request('/api/platform',{
    op:'knowledge',title:'Partner support records',text:'Our partner Acme Corp supports Zebra Systems.',audience:'staff',
  })
  assert.equal(graphDoc.status,200)
  // Indexing must not depend on visiting the graph screen.
  await db.tx(async q=>{
    await scope(q,manager.uid,'tire')
    assert.deepEqual(await graphRelatedSourceIds(q,'tire','Acme Corp'),[graphDoc.body.id])
  })
  const graphResult=await manager.request('/api/enterprise',{op:'graph'})
  assert.equal(graphResult.status,200)
  assert.ok(graphResult.body.relationships.some((relation:any)=>relation.kind==='document_mentions'&&relation.source_document===graphDoc.body.id))
  await db.tx(async q=>{
    await scope(q,manager.uid,'tire')
    assert.deepEqual(await graphRelatedSourceIds(q,'tire','How does Acme Corp provide support?'),[graphDoc.body.id])
  })
  const graphGrounded=await manager.request('/api/assistant',{
    question:'What does Acme Corp support?',language:'en',provider:'tire',
  })
  assert.equal(graphGrounded.status,200)
  assert.ok(graphGrounded.body.sources.some((source:any)=>source.id===graphDoc.body.id))
  assert.equal((await manager.request('/api/platform',{
    op:'knowledgeUpdate',id:graphDoc.body.id,version:1,title:'Revised partner record',text:'Our partner Nova Industries supports the team.',audience:'staff'
  })).status,200)
  await db.tx(async q=>{
    await scope(q,manager.uid,'tire')
    assert.deepEqual(await graphRelatedSourceIds(q,'tire','Acme Corp'),[])
    assert.deepEqual(await graphRelatedSourceIds(q,'tire','Nova Industries'),[graphDoc.body.id])
  })
  assert.equal((await manager.request('/api/platform',{op:'deleteKnowledge',id:graphDoc.body.id})).status,200)
  await db.tx(async q=>{
    await scope(q,manager.uid,'tire')
    assert.deepEqual(await graphRelatedSourceIds(q,'tire','Nova Industries'),[])
    assert.equal((await q('SELECT id FROM nexus_entities WHERE source_id=$1',[graphDoc.body.id])).length,0)
  })

  await db.tx(async (q) => {
    await scope(q, manager.uid, 'tire')
    assert.equal((await q('SELECT * FROM nexus_memories')).length, 1)
    await scope(q, outsider.uid, 'clip')
    assert.equal((await q('SELECT * FROM nexus_memories')).length, 1)
  })
})

test('provider-backed mission hierarchy uses authorized knowledge and waits for manager approval', async () => {
  const manager = await (await new Client().register('mission-provider-manager')).staff('tire', 'manager')
  const knowledge = await manager.request('/api/platform', {
    op: 'knowledge',
    title: 'Service capacity',
    text: 'Current authorized workspace record states that service capacity is 12 appointments per day.',
    audience: 'staff',
  })
  assert.equal(knowledge.status, 200)
  assert.ok(knowledge.body.id, JSON.stringify(knowledge.body))
  const storedKnowledge = await db.tx(async (q) => {
    await scope(q, manager.uid, 'tire')
    return q('SELECT id,title FROM knowledge WHERE id=$1 AND office=$2', [knowledge.body.id, 'tire'])
  })
  assert.equal(storedKnowledge.length, 1)
  const settings = {
    provider: 'openai' as const,
    model: 'deterministic-test-model',
    key: 'test-only',
    url: 'https://provider.invalid/v1/responses',
    inputPricePerMillion: 1,
    outputPricePerMillion: 1,
  }
  const activeInstructions = 'Keep reports concise and state units.'
  await db.tx(async (q) => {
    await scope(q, manager.uid, 'tire')
    await q(
      "INSERT INTO nexus_prompt_versions(id,office,version,instructions,status,created_by,approved_by,created_at,promoted_at) VALUES($1,$2,1,$3,'active',$4,$4,$5,$5)",
      [randomUUID(), 'tire', activeInstructions, manager.uid, now],
    )
    await q(
      `INSERT INTO nexus_agent_configs(office,agent_id,enabled,instructions,languages,knowledge_sources,usage_limit,cost_limit_usd,human_escalation,updated_at)
       VALUES($1,$2,true,$3,'["en"]',$4,2,2.00,true,$5)`,
      ['tire','research_analyst','Prioritize precisely quoted authorized capacity figures.',JSON.stringify([knowledge.body.id]),now],
    )
  })
  let calls = 0
  let observedSystem = ''
  const observedSystems:string[]=[]
  let critiques = 0
  const mockProvider: typeof fetch = async (_url, init) => {
    calls++
    const requestBody = JSON.parse(String(init?.body))
    observedSystem = requestBody.input[0].content
    observedSystems.push(observedSystem)
    const prompt = JSON.parse(requestBody.input[1].content)
    const handoff = prompt.question.startsWith('Check the plan') && critiques++ === 0
    return Response.json({
      output: [{
        content: [{
          type: 'output_text',
          text: JSON.stringify({
            answer: 'The authorized record reports 12 appointments per day.',
            citations: [knowledge.body.id],
            handoff,
          }),
        }],
      }],
      usage: { input_tokens: 24, output_tokens: 12 },
    })
  }
  const run = intelligence(db, vault(Buffer.from(opts.key!, 'hex')), settings, mockProvider)
  const result = await run(manager.cookie.slice('nexusLocal='.length), manager.uid, 'tire', now, {
    op: 'create',
    objective: 'Summarize current service capacity',
  })
  assert.equal(result.status, 'awaiting_approval', JSON.stringify(result))
  assert.equal(calls, 9)
  assert.match(observedSystem, /Approved organization prompt guidance/)
  assert.match(observedSystem, new RegExp(activeInstructions))
  assert.ok(observedSystems.some((system)=>system.includes('Prioritize precisely quoted authorized capacity figures.')))
  const missionId = (result as { id: string }).id
  const overview = await manager.request('/api/intelligence')
  const completedMission = overview.body.missions.find((mission: any) => mission.id === missionId)
  assert.equal(completedMission.status, 'awaiting_approval')
  assert.deepEqual(completedMission.artifact.citations, [knowledge.body.id])
  const draft=await manager.request('/api/intelligence',{op:'exportReport',missionId,format:'docx'})
  assert.equal(draft.status,200)
  assert.match(draft.body.fileName,/nexus-draft-.*\.docx$/)
  const draftText=await extractDocumentText(draft.body.mime,Buffer.from(draft.body.base64,'base64'))
  assert.match(draftText||'',/DRAFT — MANAGER APPROVAL REQUIRED/)
  assert.match(draftText||'',/12 appointments per day/)
  assert.match(draftText||'',new RegExp(knowledge.body.id))
  const denied=await (await new Client().register('report-outsider')).staff('clip','manager')
  assert.equal((await denied.request('/api/intelligence',{op:'exportReport',missionId,format:'txt'})).status,404)

  assert.match(completedMission.artifact.keyFindings[0], /12 appointments per day/)
  const replay = await manager.request('/api/intelligence', {
    op: 'replay',
    missionId,
  })
  assert.deepEqual(
    replay.body.events.map((event: any) => event.agent),
    ['System', 'Supervisor Agent', 'Research Agent', 'Analyst Agent', 'Critic Agent', 'Planner Agent', 'Research Agent', 'Analyst Agent', 'Critic Agent', 'Writer Agent', 'Supervisor Agent'],
  )
  await db.tx(async (q) => {
    await scope(q, manager.uid, 'tire')
    const usage = await q(
      'SELECT count(*)::integer AS calls, count(cost_usd)::integer AS priced_calls FROM nexus_cost_usage WHERE office=$1',
      ['tire'],
    )
    assert.equal(usage[0].calls, 9)
    assert.equal(usage[0].priced_calls, 9)
    const [agentUsage]=await q('SELECT calls,cost_usd,reserved_usd FROM nexus_agent_usage WHERE office=$1 AND agent_id=$2',['tire','research_analyst'])
    assert.equal(agentUsage.calls,2)
    assert.ok(Number(agentUsage.cost_usd)>0)
    assert.equal(Number(agentUsage.reserved_usd),0)
  })
  const profileList=await manager.request('/api/enterprise',{op:'agentList'})
  const researchProfile=profileList.body.agents.find((agent:any)=>agent.id==='research_analyst')
  assert.equal(researchProfile.configuration.usage.calls,2)
  assert.ok(researchProfile.configuration.usage.costUsd>0)
  assert.equal((await manager.request('/api/intelligence', {
    op: 'approve',
    id: missionId,
  })).status, 200)
  const approved=await manager.request('/api/intelligence',{op:'exportReport',missionId,format:'html'})
  assert.equal(approved.status,200)
  assert.match(approved.body.fileName,/nexus-approved-/)
  const html=Buffer.from(approved.body.base64,'base64').toString()
  assert.match(html,/MANAGER APPROVED/)
  assert.match(html,/12 appointments per day/)
  assert.match(html,/Content-Security-Policy/)
  assert.equal((await manager.request('/api/intelligence')).body.missions.find((m:any)=>m.id===missionId).artifact.approvalStatus,'approved')
  const priorCalls=calls
  await assert.rejects(()=>run(manager.cookie.slice('nexusLocal='.length),manager.uid,'tire',now,{
    op:'create',objective:'Summarize current service capacity again',
  }),/agent_limit_exceeded/)
  assert.equal(calls,priorCalls+1)
})

test('private link requires a matching unexpired invitation, reminders remain personal', async () => {
  const x = await new Client().register('patient')
  const y = await new Client().register('friend')
  const code = await db.tx((q) => invite(q, 'hospital', 'customer', x.name, now))
  assert.equal((await x.account({ op: 'join', code })).status, 200)
  assert.ok((await x.read()).me.links.includes('hospital'))
  const expired = await db.tx((q) => invite(q, 'haven', 'customer', x.name, now - 86400001))
  assert.equal((await x.account({ op: 'join', code: expired })).status, 403)
  await x.change({ op: 'remind', at: now + 20, type: 0 })
  now += 30
  assert.equal((await x.read()).reminders[0].fired, now)
  assert.equal((await y.read()).reminders.length, 0)
})
test('protected fields are bound to their purpose and secrets stay out of audit logs', async () => {
  const box = vault(randomBytes(32)),
    sealed = box.seal('name:a', 'value')
  assert.throws(() => box.open('name:b', sealed))
  await assert.rejects(db.tx((q) => q('DELETE FROM security_events')))
  await assert.rejects(db.tx((q) => q('UPDATE activity SET result=$1', ['changed'])))
})
test('request limit rejects excess operations', async () => {
  const r = limiter(process.env.TEST_REDIS)
  try {
    await r.check('test', 1, 60)
    await assert.rejects(r.check('test', 1, 60), /slow_down/)
  } finally {
    r.close()
  }
})
test('hosted mode stops if required backing services are absent', () => {
  assert.throws(() => config({ NODE_ENV: 'production' }))
})

test('React client registers, shows only authorized workspaces, and signs out through the served bundle', async () => {
  // A complete independent browser journey must not inherit the IP quota
  // consumed by unrelated server scenarios. Keep the real throttles enabled.
  let now=Date.now()
  const portalPassword=randomBytes(24).toString('hex')
  let deliveredCode=''
  const opts=config({NODE_ENV:'test',NEXUS_DATA:':memory:',NEXUS_KEY:randomBytes(32).toString('hex'),PORT:'31956',NEXUS_WORKERS:'off'})
  const browserApp=await application(opts,()=>now,async(_channel,_address,text)=>{deliveredCode=/\b\d{6}\b/.exec(text)?.[0]||'';return 'fixture-accepted'})
  browserApp.server.listen(opts.port,'127.0.0.1');await once(browserApp.server,'listening')
  const { JSDOM } = await import('jsdom')
  const text = async (route: string) => (await fetch(opts.origin + route)).text()
  const dom = new JSDOM(await text('/'), { url: opts.origin, runScripts: 'outside-only' })
  const w = dom.window,
    doc = w.document
  let cookie = ''
  w.fetch = async (input: any, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    headers.set('Origin', opts.origin)
    if (cookie) headers.set('Cookie', cookie)
    const r = await fetch(new URL(input, opts.origin), { ...init, headers })
    const updated = r.headers.get('set-cookie')
    if (updated) cookie = updated.split(';')[0]
    return r
  }
  w.scrollTo = () => {}
  w.HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  w.HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
  const button = (s: string) =>
    [...doc.querySelectorAll('button')].find((b) => b.textContent.trim() === s)
  async function waitFor(fn: () => unknown) {
    for (let i = 0; i < 250; i++) {
      if (fn()) return
      await new Promise((r) => setTimeout(r, 20))
    }
    assert.fail('Missing view: ' + doc.body.textContent.slice(0, 180))
  }
  try {
    w.eval(await text('/main.js'))
    await waitFor(() => button('Sign in ↗'))
    assert.ok(doc.querySelector('#services'))
    assert.ok(doc.querySelector('#solutions'))
    assert.ok(doc.body.textContent.includes('One Platform. Infinite Intelligence.'))
    assert.ok(button('Open manager portal ↗'))
    assert.ok(button('Explore Platform'))
    const unauthorizedDemo=await w.fetch('/api/batch8',{method:'GET',headers:{'X-Nexus-Account':'999','X-Nexus-Office':'tire'}})
    assert.ok([401,403].includes(unauthorizedDemo.status))
    const deniedCRM=await w.fetch('/api/crm',{method:'GET',headers:{'X-Nexus-Account':'999','X-Nexus-Office':'tire'}})
    assert.ok([401,403].includes(deniedCRM.status))

    button('Try Live Demo')!.click()
    await waitFor(()=>doc.querySelector('.nx-demo'))
    assert.ok(doc.body.textContent.includes('Fictional sample data'))
    button('Custom Agent Builder')!.click()
    await waitFor(()=>doc.body.textContent.includes('Build a sample agent'))
    button('Return to landing page')!.click()
    await waitFor(()=>button('Sign in ↗'))
    button('Sign in ↗')!.click()
    await waitFor(() => button('Create your account'))
    button('Create your account')!.click()
    await waitFor(() => doc.querySelector('input[name=name]'))
    for (const [field, value] of Object.entries({
      name: 'Portal User',
      login: 'portal-test',
      password: portalPassword,
    })) {
      doc.querySelector<HTMLInputElement>('input[name=' + field + ']')!.value = value
    }
    doc.querySelector('form')!.requestSubmit()
    await waitFor(() => doc.body.textContent.includes('Welcome back, Portal'))
    button('Account & access')!.click()
    await waitFor(() => button('Sign out'))
    assert.equal(button('Manager'), undefined)
    assert.equal(button('Employee'), undefined)
    button('Manager portal ↗')!.click()
    await waitFor(() => button('Verify password for manager access'))
    button('Verify password for manager access')!.click()
    await waitFor(() => doc.querySelector('input[name=password]'))
    doc.querySelector<HTMLInputElement>('input[name=password]')!.value=portalPassword
    doc.querySelector('form')!.requestSubmit()
    await waitFor(() => doc.querySelector('textarea[name=services]'))
    assert.equal(doc.querySelector<HTMLSelectElement>('select[name=industry]')?.options.length,42)
    for(const [field,value] of Object.entries({name:'Portal Workshop',area:'Queens',services:'Maintenance',hours:'9,13'})){
      doc.querySelector<HTMLInputElement>('[name='+field+']')!.value=value
    }
    doc.querySelector('form')!.requestSubmit()
    await waitFor(() => doc.querySelector('.nx-metrics'))
    assert.equal(doc.querySelector('.nx-title h1')?.textContent,'Portal Workshop')
    assert.ok(doc.querySelector('.nx-empty'))
    for (const label of [
      'Mission Control','Agent Swarm','Knowledge Graph','Intelligence Feed','Competitive War Room',
      'Live Voice Center','Business Operations','Customer Center','Workforce Center','Memory Center',
      'Business Solutions','Evaluation Lab','Security Center','Cost & Performance','Time Machine','Settings',
    ]) assert.ok(doc.body.textContent.includes(label), 'Missing rendered module: ' + label)
    const businessSolutionsButton=[...doc.querySelectorAll<HTMLButtonElement>('.ncc-rail nav button')]
      .find(entry=>entry.textContent?.includes('Business Solutions'))
    assert.ok(businessSolutionsButton)
    businessSolutionsButton.click()
    await waitFor(()=>doc.body.textContent.includes('BUSINESS SOLUTIONS CENTER'))
    assert.ok(doc.body.textContent.includes('Operational requests'))
    assert.ok(doc.body.textContent.includes('Integration requirements'))
    // A verified contact can authorize expired
    // administrative authorization. Drive the rendered modal, not an API bypass.
    Object.assign(opts.delivery,{live:true,emailKey:'fixture-only',emailFrom:'fixture@example.test'})
    const identity=(await (await w.fetch('/api/session')).json()).user
    const headers={'X-Nexus':'hub','Content-Type':'application/json','X-Nexus-Account':String(identity.id),'X-Nexus-Office':identity.memberships[0].office}
    const address='portal-verified@example.test'
    const sendAuth=(payload:object)=>w.fetch('/api/contact-auth',{method:'POST',headers,body:JSON.stringify(payload)})
    const begin=await (await sendAuth({op:'start',purpose:'bind',channel:'email',address,password:portalPassword})).json()
    async function deliverySettled(id:string){
      for(let i=0;i<250;i++){
        const [row]=await browserApp.db.tx(q=>q('SELECT state FROM nexus_auth_challenges WHERE id=$1',[id]))
        if(row?.state==='sent')return
        await new Promise(r=>setTimeout(r,20))
      }
      assert.fail('Verification fixture did not settle')
    }
    await deliverySettled(begin.id)
    assert.equal((await sendAuth({op:'finish',purpose:'bind',channel:'email',address,id:begin.id,code:deliveredCode})).status,200)
    now+=600001
    const denied=await w.fetch('/api/batch8',{method:'POST',headers,body:JSON.stringify({op:'enable',id:randomUUID(),enabled:true})})
    assert.equal(denied.status,403);assert.equal((await denied.json()).error,'reauth')
    await waitFor(()=>doc.querySelector('.nx-reauth-dialog[open]'))
    const modal=doc.querySelector<HTMLDialogElement>('.nx-reauth-dialog')!
    const emailInput=modal.querySelector<HTMLInputElement>('input[type=email]')!
    Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,'value')!.set!.call(emailInput,address)
    emailInput.dispatchEvent(new w.Event('input',{bubbles:true}))
    modal.querySelector<HTMLInputElement>('input[name=password]')!.value=portalPassword
    modal.querySelector('form')!.requestSubmit()
    await waitFor(()=>modal.querySelector('input[name=code]'))
    const [challenge]=await browserApp.db.tx(q=>q("SELECT id FROM nexus_auth_challenges WHERE purpose='stepup'"))
    await deliverySettled(challenge.id)
    modal.querySelector<HTMLInputElement>('input[name=code]')!.value=deliveredCode
    modal.querySelector('form')!.requestSubmit()
    await waitFor(()=>doc.querySelector('.nx-reauth-notice'))
    assert.ok(doc.body.textContent.includes('Nothing was automatically replayed'))
    assert.equal(doc.querySelector('.nx-reauth-dialog'),null)
    button('Sign out')!.click()
    await waitFor(() => button('Sign in ↗'))
    assert.ok(!doc.body.textContent.includes('Welcome back, Portal'))
    assert.equal(cookie, 'nexusLocal=')
  } finally {
    w.close()
    await browserApp.close()
  }
})

test('OpenID Connect discovery, PKCE, nonce, state and single-use flow with a simulated issuer', async () => {
  const { singleSignOn } = await import('../backend/identity.ts')
  const oidc = await import('openid-client')
  const issuer = 'https://id.example.org'
  const sso = singleSignOn(
    db,
    vault(randomBytes(32)),
    opts.origin,
    { issuer, client: 'nexus', secret: randomBytes(32).toString('hex') },
    {
      [oidc.customFetch]: async (url) => {
        assert.ok(String(url).endsWith('/.well-known/openid-configuration'))
        return Response.json({
          issuer,
          authorization_endpoint: issuer + '/authorize',
          token_endpoint: issuer + '/token',
          jwks_uri: issuer + '/keys',
          response_types_supported: ['code'],
          subject_types_supported: ['public'],
          id_token_signing_alg_values_supported: ['RS256'],
        })
      },
    },
  )
  const flow = await sso.begin(now)
  const params = new URL(flow.url).searchParams
  assert.equal(params.get('code_challenge_method'), 'S256')
  assert.ok(params.get('nonce') && params.get('state') && params.get('code_challenge'))
  const invalid = new URL(opts.origin + '/auth/callback?code=invalid&state=mismatch')
  await assert.rejects(sso.complete(now, flow.id, '', invalid))
  await assert.rejects(sso.complete(now, flow.id, '', invalid), /sso/)
})
