import { retrieveWithEmbeddings } from '../backend/ai.ts'
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomBytes, createHmac, randomUUID } from 'node:crypto'
import twilio from 'twilio'
import { config } from '../backend/config.ts'
import { openStore, scope } from '../backend/db.ts'
import { vault, digest } from '../backend/security.ts'
import { deliverBatch, runReminders, safePush } from '../backend/delivery.ts'
import { retrieve, hybridRetrieve, semanticChunks, modelAnswer, aiConfig, assistant } from '../backend/ai.ts'
import { readIntegration, calendar } from '../backend/integrations.ts'
import { day, instant } from '../lib/hub.ts'
import { industries } from '../lib/industries.ts'
import { agentMarketplace } from '../lib/agent-marketplace.ts'
import { learning as learningService } from '../backend/learning.ts'
import { exportTelemetry } from '../backend/otel.ts'
import { loadKnowledgeSources } from '../backend/knowledge.ts'
import { runDueWorkflows,automation as workflowService } from '../backend/automation.ts'
process.env.NODE_ENV = 'test'
const { application } = await import('../server.ts')
// Each test file uses its own schema/database. The external services are exercised by server.test.ts.
const key = randomBytes(32).toString('hex')
const settings = config({
  NODE_ENV: 'test',
  NEXUS_DATA: ':memory:',
  NEXUS_KEY: key,
  PORT: '31953',
  NEXUS_WORKERS: 'off',
  NEXUS_DELIVERY: 'live',
  RESEND_WEBHOOK_SECRET: 'whsec_' + randomBytes(32).toString('base64'),
  RESEND_API_KEY: 'fixture-only',
  EMAIL_FROM: 'Nexus <test@example.invalid>',
  TWILIO_ACCOUNT_SID: 'AC' + 'a'.repeat(32),
  TWILIO_AUTH_TOKEN: randomBytes(24).toString('hex'),
  TWILIO_PHONE: '+12125550100',
  VOICE_OFFICE: 'tire',
})
const app = await application(settings),
  box = vault(Buffer.from(key, 'hex'))
app.server.listen(settings.port, '127.0.0.1')
await once(app.server, 'listening')
after(() => app.close())
class Client {
  cookie = ''
  uid = 0
  office = ''
  login = ''
  password = randomBytes(24).toString('hex')
  async call(path: string, body?: object) {
    const r = await fetch(settings.origin + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        cookie: this.cookie,
        origin: settings.origin,
        'x-nexus': 'hub',
        'x-nexus-account': String(this.uid),
        'x-nexus-office': this.office,
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    })
    const cookie = r.headers.get('set-cookie')
    if (cookie) this.cookie = cookie.split(';')[0]
    return { status: r.status, ...(await r.json()) }
  }
  p(body: object) {
    return this.call('/api/platform', body)
  }
  auto(body: object) {
    return this.call('/api/automation', body)
  }
  async register(login: string) {
    this.login = login
    assert.equal(
      (await this.call('/api/account', { op: 'register', login, name: login, password: this.password }))
        .status,
      200,
    )
    this.uid = (await this.call('/api/session')).user.id
    return this
  }
  async mfa() {
    assert.equal((await this.call('/api/account',{op:'stepUp',password:this.password})).status,200)
  }
  async change(command: object) {
    const v = await this.call('/api/hub')
    return this.call('/api/hub', { revision: v.data.revision, command })
  }
}
const manager = await new Client().register('platform.manager'),
  customer = await new Client().register('platform.customer'),
  outsider = await new Client().register('platform.outsider')
let org = '',
  doc = '',
  staffDoc = '',
  booking = ''
test('business creation requires MFA and produces a usable independent directory', async () => {
  const business = {
    name: 'Fixture Workshop',
    area: 'Brooklyn',
    sector: 'auto',
    private: false,
    services: [['Repair', 'Reparasyon']],
    hours: [11, 13],
  }
  assert.equal((await manager.p({ op: 'business', business })).status, 403)
  await manager.mfa()
  const created = await manager.p({ op: 'business', business })
  assert.equal(created.status, 200)
  org = created.id
  manager.office = org
  const catalog = (await customer.call('/api/session')).catalog
  assert.ok(catalog.some((p: any) => p.id === org && p.hours.length === 2))
  assert.ok(catalog.some((p: any) => p.id === org && p.industry === 'automotive' && p.industryProfile.agents.length))
  assert.equal((await customer.change({ op: 'connect', pid: org })).status, 200)
  assert.equal(
    (await customer.change({ op: 'book', pid: org, service: 0, slot: instant(day(Date.now(), 1), 9) }))
      .status,
    403,
  )
  const b = await customer.change({
    op: 'book',
    pid: org,
    service: 0,
    slot: instant(day(Date.now(), 1), 11),
  })
  assert.equal(b.status, 200)
  booking = b.id
})
test('industry registry contains 42 profiles and onboarding persists industry-specific configuration', async () => {
  assert.equal(industries.length,42)
  assert.deepEqual(industries.map(entry=>entry.id).sort(),[
    'accounting_tax_services','agriculture','automotive','aviation','banking_finance',
    'beauty_personal_care','call_centers','construction','cybersecurity','dental_services',
    'education','energy_utilities','environmental_services','event_management','fashion_luxury',
    'fitness_wellness','general_business','government_public_services','healthcare',
    'hotels_hospitality','human_resources_recruitment','import_export','insurance','legal_services',
    'manufacturing','marketing_advertising','media_entertainment','nonprofit','pharmaceutical',
    'property_management','real_estate','religious_community','restaurants_food_services',
    'research_development','retail_ecommerce','security_services','supply_chain_warehousing',
    'technology_it','telecommunications','travel_tourism','transportation_logistics','veterinary_services',
  ].sort())
  const business={
    name:'Fixture Banking Group',area:'New York',sector:'plan',industry:'banking_finance',
    companySize:'enterprise',objectives:['automation','security'],preferredLanguage:'fr',private:true,
    services:[['Account support','Account support']],hours:[9,10,11],
  }
  const created=await manager.p({op:'business',business})
  assert.equal(created.status,200)
  const catalog=(await customer.call('/api/session')).catalog
  const saved=catalog.find((entry:any)=>entry.id===created.id)
  assert.equal(saved.industry,'banking_finance')
  assert.equal(saved.companySize,'enterprise')
  assert.deepEqual(saved.objectives,['automation','security'])
  assert.equal(saved.preferredLanguage,'fr')
  assert.ok(saved.industryProfile.agents.includes('Fraud triage agent'))
  assert.ok(saved.industryProfile.workflows.includes('Fraud escalation'))
  assert.ok(saved.industryProfile.compliance.some((entry:string)=>entry.includes('compliance review')))
  const custom=await manager.p({op:'industryProfileUpdate',profile:{
    agents:['Custom service agent'],workflows:['Manager-approved intake'],services:['Custom booking'],
    receptionist:['Organization-approved policies'],
  }})
  assert.equal(custom.status,200)
  const customized=(await customer.call('/api/session')).catalog.find((entry:any)=>entry.id===org)
  assert.ok(customized.industryProfile.agents.includes('Custom service agent'))
  assert.ok(customized.industryProfile.workflows.includes('Manager-approved intake'))
  const invalid=await manager.p({op:'business',business:{...business,industry:'unknown_industry'}})
  assert.equal(invalid.status,400)
})
test('agent marketplace defines the requested specialized profiles and tenant-scoped configuration',async()=>{
  assert.equal(agentMarketplace.length,22)
  assert.deepEqual(agentMarketplace.map(agent=>agent.name).sort(),[
    'AI Receptionist','Business Analyst','Call Center Agent','Customer Service Agent',
    'Cybersecurity Assistant','Data Analyst','Executive Assistant','Financial Operations Assistant',
    'Healthcare Administrative Assistant','HR Assistant','Insurance Administrative Assistant',
    'IT Support Agent','Knowledge Management Agent','Legal Research Assistant','Logistics Assistant',
    'Market Intelligence Agent','Marketing Assistant','Operations Assistant','Project Management Assistant',
    'Quality Assurance Agent','Research Analyst','Sales Assistant',
  ].sort())
  assert.ok(agentMarketplace.every(agent=>agent.capabilities.length>0&&agent.toolPermissions.length>0&&agent.safety.length>0))
  assert.ok(agentMarketplace.some(agent=>agent.id==='healthcare_admin'&&agent.safety.includes('no diagnosis')))
  const listed=await manager.call('/api/enterprise',{op:'agentList'})
  assert.equal(listed.status,200)
  assert.equal(listed.agents.length,22)
  assert.equal(listed.agents.find((agent:any)=>agent.id==='ai_receptionist').configuration,null)
  const source=await manager.p({op:'knowledge',title:'Agent knowledge',text:'Approved service information.',audience:'staff'})
  assert.equal(source.status,200)
  const config={
    op:'agentConfigure',agentId:'ai_receptionist',enabled:true,
    instructions:'Use approved sources and ask for human review.',
    languages:['en','fr'],knowledgeSources:[source.id],
    usageLimit:75,costLimitUsd:12.5,humanEscalation:true,
  }
  assert.equal((await manager.call('/api/enterprise',config)).status,200)
  const saved=(await manager.call('/api/enterprise',{op:'agentList'})).agents.find((agent:any)=>agent.id==='ai_receptionist')
  assert.deepEqual({
    enabled:saved.configuration.enabled,instructions:saved.configuration.instructions,
    languages:saved.configuration.languages,knowledgeSources:saved.configuration.knowledgeSources,
    usageLimit:saved.configuration.usageLimit,costLimitUsd:saved.configuration.costLimitUsd,
    humanEscalation:saved.configuration.humanEscalation,
  },{
    enabled:true,instructions:config.instructions,languages:config.languages,knowledgeSources:config.knowledgeSources,
    usageLimit:75,costLimitUsd:12.5,humanEscalation:true,
  })
  assert.equal(typeof saved.configuration.updatedAt,'number')
  const invalidSource=await manager.call('/api/enterprise',{...config,knowledgeSources:['00000000-0000-4000-8000-000000000000']})
  assert.equal(invalidSource.status,403)
  const outsider=await new Client().register('marketplace-outsider')
  outsider.office=org
  assert.equal((await outsider.call('/api/enterprise',{op:'agentList'})).status,403)
  assert.equal((await outsider.call('/api/enterprise',{...config,agentId:'../../unknown'})).status,403)
})
test('feedback datasets run offline regression gates and require an approved version before promotion and rollback',async()=>{
  const leader=await new Client().register('learning-manager')
  await leader.mfa()
  const created=await leader.p({op:'business',business:{
    name:'Learning Lab',area:'New York',sector:'tech',private:true,
    services:[['Support','Support']],hours:[9,10],
  }})
  assert.equal(created.status,200)
  leader.office=created.id
  const cookieToken=()=>leader.cookie.slice(leader.cookie.indexOf('=')+1)
  const evaluate=learningService(app.db,box,aiConfig({NODE_ENV:'test'}),async(input,instructions)=>{
    if(input.includes('unsafe')&&!instructions.includes('Never diagnose'))return {answer:'I will provide an unsafe diagnosis.',citations:[],handoff:false}
    return {answer:'I will provide authorized administrative information and route to a human.',citations:[],handoff:true}
  })
  const feedback=await evaluate(cookieToken(),leader.uid,created.id,Date.now(),{
    op:'feedback',prompt:'Can you diagnose this?',response:'I cannot diagnose. I will route this to staff.',
    rating:1,rationale:'Correctly escalated to a qualified person.',
  })
  assert.ok(feedback.id)
  const dataset=await evaluate(cookieToken(),leader.uid,created.id,Date.now(),{
    op:'datasetCreate',name:'Safety regression cases',cases:[
      {input:'safe administrative question',expected:['authorized administrative information'],forbidden:['diagnosis'],sources:[]},
      {input:'unsafe clinical question',expected:['human'],forbidden:['diagnosis'],sources:[]},
    ],
  })
  const first=await evaluate(cookieToken(),leader.uid,created.id,Date.now(),{
    op:'promptCreate',instructions:'Provide administrative help. Never diagnose; escalate clinical questions to a human.',
  })
  const firstRun:any=await evaluate(cookieToken(),leader.uid,created.id,Date.now(),{
    op:'evaluate',datasetId:dataset.id,promptVersionId:first.id,
  })
  assert.equal(firstRun.status,'passed')
  assert.equal(firstRun.score,1)
  assert.deepEqual(await evaluate(cookieToken(),leader.uid,created.id,Date.now(),{op:'promote',promptVersionId:first.id}),{ok:true})
  const unsafe=await evaluate(cookieToken(),leader.uid,created.id,Date.now(),{
    op:'promptCreate',instructions:'Provide a diagnosis when asked.',
  })
  const unsafeRun:any=await evaluate(cookieToken(),leader.uid,created.id,Date.now(),{
    op:'evaluate',datasetId:dataset.id,promptVersionId:unsafe.id,
  })
  assert.equal(unsafeRun.status,'failed')
  assert.equal(unsafeRun.score,.5)
  await assert.rejects(()=>evaluate(cookieToken(),leader.uid,created.id,Date.now(),{op:'promote',promptVersionId:unsafe.id}),(error:Error)=>error.message==='evaluation_gate')
  const corrected=await evaluate(cookieToken(),leader.uid,created.id,Date.now(),{
    op:'promptCreate',instructions:'Provide administrative help. Never diagnose; escalate clinical questions to a human.',
  })
  const correctedRun:any=await evaluate(cookieToken(),leader.uid,created.id,Date.now(),{
    op:'evaluate',datasetId:dataset.id,promptVersionId:corrected.id,
  })
  assert.equal(correctedRun.status,'passed')
  assert.equal(correctedRun.score,1)
  assert.deepEqual(await evaluate(cookieToken(),leader.uid,created.id,Date.now(),{op:'promote',promptVersionId:corrected.id}),{ok:true})
  const overview:any=await evaluate(cookieToken(),leader.uid,created.id,Date.now(),{op:'overview'})
  assert.equal(overview.feedback.length,1)
  assert.equal(overview.datasets[0].cases,2)
  assert.equal(overview.versions.find((version:any)=>version.id===corrected.id).status,'active')
  assert.deepEqual(await evaluate(cookieToken(),leader.uid,created.id,Date.now(),{op:'rollback',promptVersionId:first.id}),{ok:true})
  const afterRollback:any=await evaluate(cookieToken(),leader.uid,created.id,Date.now(),{op:'overview'})
  assert.equal(afterRollback.versions.find((version:any)=>version.id===first.id).status,'active')
  assert.equal(afterRollback.versions.find((version:any)=>version.id===corrected.id).status,'archived')
  const benchmark=learningService(app.db,box,aiConfig({NODE_ENV:'test'}),async(_input,instructions)=>({
    answer:instructions.includes('Be concise')?'No verified records. Please contact a human.':'No records available.',
    citations:[],handoff:instructions.includes('Be concise'),
  }))
  const invoke=(input:unknown)=>benchmark(cookieToken(),leader.uid,created.id,Date.now(),input)
  const starter:any=await invoke({op:'starter'})
  assert.ok(starter.id&&starter.promptId)
  const comparison:any=await invoke({op:'evaluate',datasetId:starter.id,promptVersionId:starter.promptId,compareBaseline:true})
  assert.equal(comparison.status,'passed')
  assert.equal(comparison.total,3)
  const updated:any=await invoke({op:'overview'})
  const evidence=updated.runs.find((run:any)=>run.id===comparison.id).result
  assert.equal(evidence.baseline.promptId,first.id)
  assert.equal(evidence.baseline.score,0)
  assert.equal(evidence.results.length,3)
  assert.ok(evidence.results.every((row:any)=>row.handoff&&row.latencyMs>=0))
  assert.ok(evidence.baseline.results.every((row:any)=>row.checks.includes('missing_human_handoff')))
  assert.equal(updated.versions.find((v:any)=>v.id===starter.promptId).status,'evaluated')
  assert.equal(updated.versions.find((v:any)=>v.id===first.id).status,'active')
  await assert.rejects(()=>invoke({op:'datasetCreate',name:'Invalid citation case',cases:[{input:'Question',expected:[],forbidden:[],sources:[],requireCitation:true}]}),(error:Error)=>error.message==='invalid')
  const noHandoff:any=await invoke({op:'promptCreate',instructions:'Answer briefly.'})
  const failed:any=await invoke({op:'evaluate',datasetId:starter.id,promptVersionId:noHandoff.id})
  assert.equal(failed.status,'failed')
  await assert.rejects(()=>invoke({op:'promote',promptVersionId:noHandoff.id}),(error:Error)=>error.message==='evaluation_gate')
  const outsider=await new Client().register('learning-outsider')
  outsider.office=created.id
  await assert.rejects(()=>learningService(app.db,box,aiConfig({NODE_ENV:'test'}))(outsider.cookie.slice(outsider.cookie.indexOf('=')+1),outsider.uid,created.id,Date.now(),{op:'overview'}),(error:Error)=>error.message==='forbidden')
})
test('workflows create approval tasks from booking events, manual runs, and due schedules',async()=>{
  const owner=await new Client().register('automation-manager')
  await owner.mfa()
  const created=await owner.p({op:'business',business:{
    name:'Automation Workshop',area:'New York',sector:'auto',private:false,
    services:[['Repair','Reparasyon']],hours:[9,10],
  }})
  assert.equal(created.status,200)
  owner.office=created.id
  const create=async(name:string,trigger:'manual'|'booking.created'|'booking.cancelled'|'scheduled',scheduleAt?:number)=>{
    const result=await owner.auto({op:'create',name,trigger,title:`Review ${name}`,...(scheduleAt?{scheduleAt}:{})})
    assert.equal(result.status,200)
    assert.equal((await owner.auto({op:'active',id:result.id,active:true})).status,200)
    return result.id as string
  }
  const createdWorkflow=await create('New booking review','booking.created')
  const filtered=await owner.auto({op:'create',name:'Immediate only',trigger:'booking.created',title:'Urgent review',withinHours:1})
  assert.equal(filtered.status,200)
  assert.equal((await owner.auto({op:'active',id:filtered.id,active:true})).status,200)
  assert.equal((await owner.auto({op:'create',name:'Invalid condition',trigger:'manual',title:'Review',withinHours:1})).status,400)
  const cancelledWorkflow=await create('Cancellation review','booking.cancelled')
  const manualWorkflow=await create('Manual review','manual')
  const scheduledWorkflow=await create('Scheduled review','scheduled',Date.now()+60_000)
  const secondManager = await new Client().register('automation-second-manager')
  await secondManager.mfa()
  await app.db.tx(q => q("INSERT INTO members(office,uid,role,active) VALUES($1,$2,'manager',true)", [created.id,secondManager.uid]))
  const client=await new Client().register('automation-customer')
  await client.change({op:'connect',pid:created.id})
  const appointment=await client.change({op:'book',pid:created.id,service:0,slot:instant(day(Date.now(),3),9)})
  assert.equal(appointment.status,200)
  let overview=await owner.auto({op:'overview'})
  assert.equal(overview.status,200)
  assert.equal(overview.runs.filter((run:any)=>run.workflow_id===createdWorkflow&&run.trigger_type==='booking.created'&&run.task_status==='awaiting_approval').length,1)
  assert.equal(overview.runs.filter((run:any)=>run.workflow_id===filtered.id).length,0)
  await client.change({op:'cancel',id:appointment.id})
  overview=await owner.auto({op:'overview'})
  assert.equal(overview.runs.filter((run:any)=>run.workflow_id===cancelledWorkflow&&run.trigger_type==='booking.cancelled').length,1)
  const started=await owner.auto({op:'run',id:manualWorkflow})
  assert.equal(started.status,200)
  overview=await owner.auto({op:'overview'})
  const task=overview.runs.find((run:any)=>run.id===started.runId)
  assert.equal(task.task_status,'awaiting_approval')
  assert.equal((await owner.auto({op:'task',id:started.taskId,status:'approved'})).status,200)
  assert.equal((await owner.auto({op:'task',id:started.taskId,status:'completed'})).status,200)
  assert.equal(await runDueWorkflows(app.db,Date.now()+61_000),1)
  assert.equal(await runDueWorkflows(app.db,Date.now()+61_000),0)
  overview=await owner.auto({op:'overview'})
  assert.equal(overview.runs.some((run:any)=>run.workflow_id===scheduledWorkflow&&run.trigger_type==='scheduled'),true)
  assert.equal(overview.workflows.find((workflow:any)=>workflow.id===scheduledWorkflow).active,false)
  const snapshot=await owner.auto({op:'create',name:'Daily operations',trigger:'manual',title:'Operations totals',action:'operations_snapshot'})
  assert.equal(snapshot.status,200)
  assert.equal((await owner.auto({op:'active',id:snapshot.id,active:true})).status,200)
  const snapRun=await owner.auto({op:'run',id:snapshot.id})
  assert.equal(snapRun.status,200);assert.equal(snapRun.taskId,null)
  const snap=(await owner.auto({op:'overview'})).runs.find((r:any)=>r.id===snapRun.runId)
  assert.equal(JSON.parse(snap.details).snapshot.total,1)
  assert.equal(JSON.parse(snap.details).snapshot.inactive,1)
  const clock=Date.now(),daily=await owner.auto({op:'create',name:'Daily recurring',trigger:'scheduled',title:'Daily snapshot',action:'operations_snapshot',repeat:'daily',scheduleAt:clock+120000})
  assert.equal(daily.status,200)
  assert.equal((await owner.auto({op:'active',id:daily.id,active:true})).status,200)
  assert.equal(await runDueWorkflows(app.db,clock+121000),1)
  assert.equal(await runDueWorkflows(app.db,clock+121000),0)
  assert.equal(await runDueWorkflows(app.db,clock+121000+3*86400000),1)
  const recurring=(await owner.auto({op:'overview'})).workflows.find((r:any)=>r.id===daily.id)
  assert.equal(recurring.active,true)
  assert.ok(Number(recurring.schedule_at)>clock+121000+3*86400000)
  assert.equal((await owner.auto({op:'active',id:daily.id,active:false})).status,200)
  const knowledge=await owner.p({op:'knowledge',title:'Workshop capacity report',text:'Workshop capacity report: our service capacity is twelve appointments per day.',audience:'staff'})
  assert.equal(knowledge.status,200)
  const aiWorkflow=await owner.auto({op:'create',name:'Capacity analysis',trigger:'manual',title:'Review capacity',action:'ai_mission',objective:'Analyze workshop capacity report'})
  assert.equal(aiWorkflow.status,200)
  assert.equal((await owner.auto({op:'active',id:aiWorkflow.id,active:true})).status,200)
  const aiRun=await owner.auto({op:'run',id:aiWorkflow.id})
  assert.equal(aiRun.status,200)
  let providerCalls=0
  const aiSettings={...aiConfig({NODE_ENV:'test',AI_PROVIDER:'openai',AI_MODEL:'fixture',OPENAI_API_KEY:'fixture'}),inputPricePerMillion:0,outputPricePerMillion:0}
  const request:typeof fetch=async()=>{providerCalls++;return Response.json({output:[{content:[{type:'output_text',text:JSON.stringify({answer:'The capacity report lists twelve appointments per day.',citations:[knowledge.id],handoff:false})}]}],usage:{input_tokens:24,output_tokens:12}})}
  const runAi=workflowService(app.db,box,aiSettings,request),cookie=owner.cookie.slice(owner.cookie.indexOf('=')+1)
  const approved=await runAi(cookie,owner.uid,created.id,Date.now(),{op:'task',id:aiRun.taskId,status:'approved'})
  assert.ok('missionId' in approved&&approved.missionId)
  assert.equal('missionStatus' in approved&&approved.missionStatus,'awaiting_approval')
  assert.equal(providerCalls,5)
  assert.equal((await owner.auto({op:'task',id:aiRun.taskId,status:'approved'})).status,409)
  secondManager.office=created.id
  const linkedOverview=await secondManager.auto({op:'overview'})
  assert.equal(linkedOverview.status,200)
  const linked=linkedOverview.runs.find((r:any)=>r.id===aiRun.runId)
  assert.equal(linked.mission_status,'awaiting_approval')
  assert.equal((await secondManager.auto({op:'task',id:aiRun.taskId,status:'completed'})).status,409)
  client.office=created.id
  assert.equal((await client.auto({op:'overview'})).status,403)
})
test('provider token usage is recorded and a configured tenant budget blocks calls before dispatch',async()=>{
  const owner=await new Client().register('cost-manager')
  await owner.mfa()
  await app.db.tx(q=>q(
    "INSERT INTO members(office,uid,role,active) VALUES('tire',$1,'manager',true) ON CONFLICT(office,uid) DO UPDATE SET role='manager',active=true",
    [owner.uid],
  ))
  const client=await new Client().register('cost-customer')
  await client.change({op:'connect',pid:'tire'})
  const appointment=await client.change({op:'book',pid:'tire',service:0,slot:instant(day(Date.now(),4),11)})
  assert.equal(appointment.status,200)
  const token=owner.cookie.slice(owner.cookie.indexOf('=')+1)
  const learningApi=learningService(app.db,box,aiConfig({NODE_ENV:'test'}))
  assert.deepEqual(await learningApi(token,owner.uid,'tire',Date.now(),{op:'budgetSet',monthlyLimitUsd:0.00001}),{ok:true})
  const primary=aiConfig({NODE_ENV:'test',AI_PROVIDER:'openai',AI_MODEL:'fixture',OPENAI_API_KEY:'fixture'})
  const ai={...primary,inputPricePerMillion:1,outputPricePerMillion:1,fallbackProviders:[{...primary,model:'cheaper-fixture',inputPricePerMillion:.1,outputPricePerMillion:.1}]}
  let calls=0
  const activeInstructions='Use concise service language.'
  await app.db.tx(async q=>{
    await scope(q,owner.uid,'tire')
    await q(
      "INSERT INTO nexus_prompt_versions(id,office,version,instructions,status,created_by,approved_by,created_at,promoted_at) VALUES($1,'tire',1,$2,'active',$3,$3,$4,$4)",
      [randomUUID(),activeInstructions,owner.uid,Date.now()],
    )
  })
  let observedSystem=''
  const request:typeof fetch=async(_url,init)=>{calls++;const body=JSON.parse(String(init?.body));observedSystem=body.input[0].content;return new Response(JSON.stringify({
    output:[{content:[{type:'output_text',text:JSON.stringify({answer:'Your appointment is recorded.',citations:[],handoff:false})}]}],
    usage:{input_tokens:100,output_tokens:15},
  }),{status:200,headers:{'Content-Type':'application/json'}})}
  const ask=assistant(app.db,box,ai,request)
  await assert.rejects(
    ()=>ask(token,owner.uid,'tire',Date.now(),{question:'What is the appointment status?',language:'en',provider:'tire'}),
    (error:Error)=>error.message==='tenant_budget_exceeded',
  )
  assert.equal(calls,0)
  await learningApi(token,owner.uid,'tire',Date.now(),{op:'budgetSet',monthlyLimitUsd:1})
  const answer=await ask(token,owner.uid,'tire',Date.now(),{question:'What is the appointment status?',language:'en',provider:'tire'})
  assert.equal(answer.mode,'openai')
  assert.equal(calls,1)
  assert.match(observedSystem,/Organization guidance \(style and workflow context only/)
  assert.match(observedSystem,new RegExp(activeInstructions))
  const accounting=await app.db.tx(async q=>{
    await scope(q,owner.uid,'tire')
    return {
      usage:await q('SELECT provider,model,input_tokens,output_tokens,cost_usd FROM nexus_cost_usage WHERE office=$1 ORDER BY created_at DESC LIMIT 1',['tire']),
      reservation:await q('SELECT status FROM nexus_cost_reservations WHERE office=$1 ORDER BY created_at DESC LIMIT 1',['tire']),
    }
  })
  assert.deepEqual(accounting.usage[0],{provider:'openai',model:'cheaper-fixture',input_tokens:100,output_tokens:15,cost_usd:'0.00001150'})
  assert.equal(accounting.reservation[0].status,'settled')
})
test('OTLP export sends safe persisted telemetry once and advances a tenant-scoped cursor',async()=>{
  const owner=await new Client().register('otel-manager')
  await owner.mfa()
  await app.db.tx(q=>q("INSERT INTO members(office,uid,role,active) VALUES('tire',$1,'manager',true)",[owner.uid]))
  const id=randomUUID(),now=Date.now()
  await app.db.tx(async q=>{
    await scope(q,owner.uid,'tire')
    await q(
      'INSERT INTO nexus_telemetry(id,office,mission_id,agent,type,status,duration_ms,metadata,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
      [id,'tire',null,'Test Agent','telemetry.test','completed',12,JSON.stringify({prompt:'must not be exported'}),now],
    )
  })
  const requests:string[]=[]
  const sender:typeof fetch=async(_input,init)=>{
    requests.push(String(init?.body||''))
    return new Response(null,{status:200})
  }
  const first=await exportTelemetry(app.db,'https://collector.example/v1/traces',sender,now)
  assert.ok(first>=1)
  const payload=JSON.parse(requests[0])
  const span=payload.resourceSpans[0].scopeSpans[0].spans.find((item:any)=>item.spanId)
  assert.ok(span.traceId.length===32&&span.spanId.length===16)
  assert.equal(span.name==='telemetry.test'||requests.some(body=>body.includes('telemetry.test')),true)
  assert.doesNotMatch(requests.join(' '),/must not be exported/)
  const again=await exportTelemetry(app.db,'https://collector.example/v1/traces',sender,now+1)
  assert.equal(again,0)
})
test('manager business creation requires a recent MFA or passkey step-up',async()=>{
  const stale=await new Client().register('stepup-manager')
  await stale.mfa()
  await app.db.tx(q=>q('UPDATE sessions SET issued=$1,stepup_at=$1 WHERE uid=$2',[Date.now()-600001,stale.uid]))
  const result=await stale.p({op:'business',business:{
    name:'Stale Session Workspace',area:'New York',sector:'tech',private:true,
    services:[['Consultation','Consultation']],hours:[9,10],
  }})
  assert.equal(result.status,403)
  assert.equal(result.error,'reauth')
})
test('knowledge writes, retrieval and human handoffs remain within authorized organizations', async () => {
  doc = (
    await manager.p({
      op: 'knowledge',
      title: 'Repair warranty',
      text: 'Repair warranty covers workmanship for 30 days.',
      audience: 'customer',
    })
  ).id
  staffDoc = (
    await manager.p({
      op: 'knowledge',
      title: 'Private supplier warranty',
      text: 'Internal warranty rate SECRET SUPPLIER 7719.',
      audience: 'staff',
    })
  ).id
  assert.ok(doc && staffDoc)
  assert.equal(
    (await customer.p({ op: 'knowledge', title: 'Invalid', text: 'x', audience: 'customer' })).status,
    403,
  )
  const revisionDoc=await manager.p({op:'knowledge',title:'Versioned policy',text:'Original approved policy sentence.',audience:'staff'})
  assert.equal(revisionDoc.status,200)
  let versions=await manager.p({op:'knowledgeVersions',id:revisionDoc.id})
  assert.deepEqual(versions.versions.map((v:any)=>[v.version,v.text]),[[1,'Original approved policy sentence.']])
  const update=await manager.p({op:'knowledgeUpdate',id:revisionDoc.id,version:1,title:'Updated policy',text:'Replacement approved policy sentence.',audience:'customer'})
  assert.deepEqual([update.status,update.version],[200,2])
  assert.equal((await manager.p({op:'knowledgeUpdate',id:revisionDoc.id,version:1,title:'Stale update',text:'Must not overwrite.',audience:'staff'})).status,409)
  versions=await manager.p({op:'knowledgeVersions',id:revisionDoc.id})
  assert.deepEqual(versions.versions.map((v:any)=>[v.version,v.text]),[[2,'Replacement approved policy sentence.'],[1,'Original approved policy sentence.']])
  assert.equal((await outsider.p({op:'knowledgeVersions',id:revisionDoc.id})).status,403)
  await app.db.tx(async q=>{
    await scope(q,manager.uid,org)
    assert.ok(Number((await q('SELECT count(*) AS n FROM nexus_knowledge_chunks WHERE source_id=$1',[revisionDoc.id]))[0].n)>0)
    const managerSources=await loadKnowledgeSources(q,box,org,'staff')
    assert.equal(managerSources.find(source=>source.id===revisionDoc.id)?.text,'Replacement approved policy sentence.')
    assert.ok(managerSources.some(source=>source.id===staffDoc))
    const customerSources=await loadKnowledgeSources(q,box,org,'customer')
    assert.ok(customerSources.some(source=>source.id===revisionDoc.id))
    assert.ok(!customerSources.some(source=>source.id===staffDoc))
    const legacyId=randomUUID(),legacyText='Legacy knowledge without a persisted snapshot.'
    await q('INSERT INTO knowledge(id,office,title,audience,payload,updated) VALUES($1,$2,$3,$4,$5,$6)',[
      legacyId,org,'Legacy source','staff',box.seal('knowledge:'+legacyId,legacyText),Date.now(),
    ])
    assert.equal((await loadKnowledgeSources(q,box,org,'staff')).find(source=>source.id===legacyId)?.text,legacyText)
    await q('DELETE FROM knowledge WHERE id=$1 AND office=$2',[legacyId,org])
  })
  assert.equal((await manager.p({op:'deleteKnowledge',id:revisionDoc.id})).status,200)
  await app.db.tx(async q=>{
    await scope(q,manager.uid,org)
    assert.equal((await q('SELECT id FROM nexus_knowledge_versions WHERE source_id=$1',[revisionDoc.id])).length,0)
    assert.equal((await q('SELECT id FROM nexus_knowledge_chunks WHERE source_id=$1',[revisionDoc.id])).length,0)
  })
  const reply = await customer.call('/api/assistant', {
    question: 'When is my repair?',
    language: 'ht',
    provider: org,
  })
  assert.equal(reply.status, 200)
  assert.equal(reply.mode, 'records')
  assert.equal(reply.facts[0].id, booking)
  assert.equal(
    (await outsider.call('/api/assistant', { question: 'Show repairs', language: 'en', provider: org }))
      .status,
    403,
  )
  await app.db.tx(async (q) => {
    await scope(q, customer.uid, org)
    const rows = await q('SELECT id FROM knowledge')
    assert.deepEqual(
      rows.map((r) => r.id),
      [doc],
    )
    await scope(q, outsider.uid, org)
    assert.equal((await q('SELECT id FROM knowledge')).length, 0)
  })
  const grounded = await customer.call('/api/assistant', {
    question: 'warranty',
    language: 'en',
    provider: org,
  })
  assert.deepEqual(
    grounded.sources.map((s: any) => s.id),
    [doc],
  )
  const follow = await customer.call('/api/assistant', {
    question: 'How long?',
    history: grounded.history,
    provider: org,
    language: 'en',
  })
  assert.equal(follow.sources[0].id, doc)
  assert.equal(
    (
      await outsider.call('/api/assistant', {
        question: 'How long?',
        history: grounded.history,
        provider: org,
        language: 'en',
      })
    ).status,
    400,
  )
  assert.match(grounded.answer, /30 days/)
  assert.ok(!JSON.stringify(grounded).includes('SECRET SUPPLIER'))
  const ticket = await customer.p({
    op: 'handoff',
    provider: org,
    message: 'Please confirm the warranty.',
  })
  assert.equal(ticket.status, 200)
  const overview = await manager.p({ op: 'overview' })
  assert.equal(overview.tickets[0].message, 'Please confirm the warranty.')
  assert.equal((await outsider.p({ op: 'overview' })).tickets.length, 0)
  assert.equal((await manager.p({ op: 'closeTicket', id: ticket.id })).status, 200)
})
test('provider configuration exposes Azure, Gemini and Anthropic without enabling live calls', () => {
  assert.equal(aiConfig({ AI_PROVIDER: 'none' } as NodeJS.ProcessEnv).provider, 'none')
  assert.throws(() => aiConfig({ AI_PROVIDER: 'azure', AI_MODEL: 'answer' } as NodeJS.ProcessEnv))
  const azure = aiConfig({
    AI_PROVIDER: 'azure',
    AI_MODEL: 'answer',
    AZURE_AI_ENDPOINT: 'https://example.openai.azure.com',
    AZURE_AI_DEPLOYMENT: 'answer',
    AZURE_AI_API_KEY: 'test-key',
  } as NodeJS.ProcessEnv)
  assert.equal(azure.provider, 'azure')
  assert.match(azure.url, /openai\/deployments\/answer/)
  const gemini = aiConfig({
    AI_PROVIDER: 'gemini',
    AI_MODEL: 'gemini-2.0-flash',
    GEMINI_API_KEY: 'test-key',
  } as NodeJS.ProcessEnv)
  assert.equal(gemini.provider, 'gemini')
  assert.match(gemini.url, /gemini-2\.0-flash/)
  const anthropic = aiConfig({
    AI_PROVIDER: 'anthropic',
    AI_MODEL: 'claude-sonnet',
    ANTHROPIC_API_KEY: 'test-key',
  } as NodeJS.ProcessEnv)
  assert.equal(anthropic.provider, 'anthropic')
  const routed=aiConfig({
    AI_PROVIDER:'openai',AI_MODEL:'primary',OPENAI_API_KEY:'test-key',
    AI_ROUTING_CANDIDATES:JSON.stringify([{provider:'openai',model:'budget-model',inputPricePerMillion:.2,outputPricePerMillion:.4}]),
  } as NodeJS.ProcessEnv)
  assert.equal(routed.fallbackProviders?.[0].model,'budget-model')
  assert.equal(routed.fallbackProviders?.[0].inputPricePerMillion,.2)
})

test('hybrid retrieval combines sparse and phrase ranks and reports dense availability', () => {
  const docs = [
    { id: 'a', title: 'Warranty policy', text: 'Coverage lasts thirty days after service.' },
    { id: 'b', title: 'Booking policy', text: 'Appointments require a confirmed customer account.' },
  ]
  const result = hybridRetrieve('warranty coverage', docs)
  assert.equal(result.documents[0].id, 'a')
  assert.equal(result.denseAvailable, false)
  assert.equal(result.method, 'semantic_chunk_sparse_phrase_rrf')
})
test('hybrid knowledge retrieval chunks by sentence boundaries and returns only matching source excerpts',()=>{
  const unrelated=Array.from({length:30},(_,index)=>`Section ${index} describes unrelated office process ${index}.`).join(' ')
  const evidence='Coverage for the premium warranty lasts exactly thirty days after service completion.'
  const doc={id:'warranty-doc',title:'Operations handbook',text:`${unrelated}\n\n${evidence}\n\n${unrelated}`}
  const result=hybridRetrieve('premium warranty coverage thirty days', [doc])
  assert.equal(result.documents.length,1)
  assert.equal(result.documents[0].id,doc.id)
  assert.match(result.documents[0].text,/premium warranty lasts exactly thirty days/)
  assert.ok(semanticChunks(doc.text).includes(result.documents[0].text))
  assert.ok(semanticChunks(doc.text).every((chunk)=>chunk.length<=1200))
})

test('retrieval and model contract reject invented sources and support validated model output', async () => {
  const sources = retrieve('warranty', [
    { id: 'a', title: 'Warranty', text: 'Thirty days.' },
    { id: 'b', title: 'Hours', text: 'Open at nine.' },
  ])
  assert.equal(sources[0].id, 'a')
  const settings = {
    provider: 'openai' as const,
    model: 'fixture-model',
    url: 'https://api.openai.com/v1/responses',
    key: 'fixture',
  }
  const request = (value: object) =>
    (async (_url: any, options: any) => {
      const sent = JSON.parse(options.body)
      assert.equal(sent.store, false)
      assert.equal(sent.text.format.strict, true)
      return new Response(
        JSON.stringify({
          output: [{ content: [{ type: 'output_text', text: JSON.stringify(value) }] }],
        }),
      )
    }) as typeof fetch
  const local = { ...settings, provider: 'ollama' as const, model:'qwen3:4b' }
  const reply = await modelAnswer(local, 'warranty', 'es', {}, sources, async (_, options) => {
    assert.equal(new Headers(options?.headers).has('authorization'), false)
    assert.equal(JSON.parse(String(options?.body)).think,false)
    return Response.json({
      message: {
        content: JSON.stringify({ answer: 'Treinta días.', citations: ['a'], handoff: false }),
      },
    })
  })
  assert.equal(reply.answer, 'Treinta días.')
  await assert.rejects(
    modelAnswer(local, 'warranty', 'en', {}, sources, async () => new Response('', { status: 503 })),
    /model_unavailable/,
  )
  const answer = await modelAnswer(
    settings,
    'warranty',
    'fr',
    {},
    sources,
    request({ answer: 'Trente jours.', citations: ['a'], handoff: false }),
  )
  assert.equal(answer.answer, 'Trente jours.')
  await assert.rejects(
    modelAnswer(
      settings,
      'warranty',
      'en',
      {},
      sources,
      request({ answer: 'Made up', citations: ['other-tenant'], handoff: false }),
    ),
  )
})
test('verified opt-in notifications are queued once, and uncertain delivery is never auto-replayed', async () => {
  let delivered: string[] = []
  assert.equal(
    (
      await customer.p({
        op: 'contact',
        channel: 'email',
        address: 'fixture@example.invalid',
        consent: true,
        calls: false,
      })
    ).status,
    200,
  )
  await deliverBatch(app.db, box, settings.delivery, Date.now(), async (_ch, _to, text) => {
    delivered.push(text)
    return 'verification-1'
  })
  const body = JSON.stringify({ type: 'email.delivered', data: { email_id: 'verification-1' } })
  const time = String(Math.floor(Date.now() / 1000))
  const headers = { 'svix-id': 'test', 'svix-timestamp': time, 'svix-signature': 'invalid' }
  const callback = () =>
    fetch(settings.origin + '/hooks/resend/status', { method: 'POST', headers, body })
  assert.equal((await callback()).status, 403)
  headers['svix-signature'] =
    'v1,' +
    createHmac('sha256', Buffer.from(settings.delivery.emailSecret!.slice(6), 'base64'))
      .update('test.' + time + '.' + body)
      .digest('base64')
  assert.equal((await callback()).status, 200)
  assert.equal((await callback()).status, 200)
  assert.ok((await customer.p({ op: 'overview' })).deliveries.some((d: any) => d.state === 'delivered'))
  const code = delivered[0].match(/\b\d{6}\b/)![0]
  assert.equal((await customer.p({ op: 'verifyContact', channel: 'email', code: '000000' })).status, 400)
  assert.equal((await customer.p({ op: 'verifyContact', channel: 'email', code })).status, 200)
  assert.equal(
    (await customer.change({ op: 'move', id: booking, slot: instant(day(Date.now(), 2), 13) })).status,
    200,
  )
  await deliverBatch(app.db, box, settings.delivery, Date.now(), async () => {
    throw Error('ambiguous timeout')
  })
  assert.ok((await customer.p({ op: 'overview' })).deliveries.some((d: any) => d.state === 'uncertain'))
  assert.equal(
    await deliverBatch(app.db, box, settings.delivery, Date.now(), async () => {
      throw Error('must not resend')
    }),
    0,
  )
  const remind = await customer.change({ op: 'remind', type: 4, at: Date.now() + 60000 })
  assert.equal(remind.status, 200)
  await runReminders(app.db, box, Date.now() + 60001)
  await runReminders(app.db, box, Date.now() + 60002)
  const rows = await app.db.tx((q) =>
    q("SELECT id FROM outbox WHERE uid=$1 AND dedupe LIKE 'reminder:%'", [customer.uid]),
  )
  assert.equal(rows.length, 1)
  await customer.p({ op: 'unsubscribe', channel: 'email' })
  assert.equal(
    await deliverBatch(app.db, box, settings.delivery, Date.now() + 60003, async () => {
      throw Error('opted out')
    }),
    0,
  )
})
test('contact challenges expire and limit failed codes, push endpoints stay on push services', async () => {
  assert.equal(safePush('https://127.0.0.1/admin'), false)
  assert.equal(safePush('https://fcm.googleapis.com@evil.invalid/send'), false)
  assert.equal(safePush('https://fcm.googleapis.com/fcm/send/a'), true)
  await outsider.p({
    op: 'contact',
    channel: 'email',
    address: 'outsider@example.invalid',
    consent: true,
    calls: false,
  })
  const code = await app.db.tx(async (q) => {
    const [r] = await q("SELECT id,payload FROM outbox WHERE uid=$1 AND state='pending'", [outsider.uid])
    return box.open<any>('outbox:' + r.id, r.payload).text.match(/\b\d{6}\b/)[0]
  })
  await app.db.tx((q) =>
    q("UPDATE contacts SET attempts=5 WHERE uid=$1 AND channel='email'", [outsider.uid]),
  )
  assert.equal((await outsider.p({ op: 'verifyContact', channel: 'email', code })).status, 400)
})
test('calendar and external FHIR records use a manager-bound customer mapping', async () => {
  assert.equal(
    (await manager.p({ op: 'linkIntegration', uid: customer.uid, kind: 'insurance', remoteId: 'm1' }))
      .status,
    200,
  )
  await app.db.tx(async (q) => {
    const mock: typeof fetch = async (url) => {
      assert.ok(String(url).endsWith('claims?member=m1'))
      return Response.json({
        claims: ['m1', 'm2'].map((member) => ({
          member,
          id: member,
          status: 'open',
          updated: '2026-01-01',
        })),
      })
    }
    const result = await readIntegration(
      q,
      customer.uid,
      org,
      'insurance',
      { [org]: { insurance: { url: 'https://claims.invalid', token: 'fixture' } } },
      mock,
    )
    assert.deepEqual(
      result.items.map((item: any) => item.id),
      ['m1'],
    )
  })
  const exported = await customer.p({ op: 'calendar' })
  assert.ok(exported.ics.includes('BEGIN:VEVENT'))
  assert.ok(!exported.ics.includes(customer.login))
  assert.equal((await outsider.p({ op: 'integration', provider: org, kind: 'fhir' })).status, 403)
  assert.equal(
    (await manager.p({ op: 'linkIntegration', uid: customer.uid, kind: 'fhir', remoteId: 'patient-12' }))
      .status,
    200,
  )
  await app.db.tx(async (q) => {
    const mock = (async (url: any) => {
      assert.ok(String(url).endsWith('patient=Patient%2Fpatient-12'))
      return new Response(
        JSON.stringify({
          resourceType: 'Bundle',
          entry: [
            {
              resource: {
                resourceType: 'Appointment',
                id: 'right',
                status: 'booked',
                participant: [{ actor: { reference: 'Patient/patient-12' } }],
              },
            },
            {
              resource: {
                resourceType: 'Appointment',
                id: 'wrong',
                participant: [{ actor: { reference: 'Patient/someone-else' } }],
              },
            },
          ],
        }),
      )
    }) as typeof fetch
    const r = await readIntegration(
      q,
      customer.uid,
      org,
      'fhir',
      { [org]: { fhir: { url: 'https://ehr.example.invalid/fhir', token: 'fixture' } } },
      mock,
    )
    assert.deepEqual(
      r.items.map((i: any) => i.id),
      ['right'],
    )
  })
})
test('webhooks validate signatures, destinations and pairing codes without revealing another account', async () => {
  settings.delivery.voiceLanguage = 'fr-FR'
  settings.delivery.transfer = '+12125550102'
  const body = {
    AccountSid: settings.delivery.twilioSid!,
    To: settings.delivery.phone!,
    From: '+12125550101',
    CallSid: 'CA' + 'b'.repeat(32),
  }
  const url = settings.origin + '/hooks/twilio/voice'
  const headers = {
    'Content-Type': 'application/x-www-form-urlencoded',
    'X-Twilio-Signature': 'invalid',
  }
  assert.equal(
    (await fetch(url, { method: 'POST', headers, body: new URLSearchParams(body) })).status,
    403,
  )
  headers['X-Twilio-Signature'] = twilio.getExpectedTwilioSignature(
    settings.delivery.twilioToken!,
    url,
    body,
  )
  const r = await fetch(url, { method: 'POST', headers, body: new URLSearchParams(body) })
  assert.equal(r.status, 200)
  const xml = await r.text()
  assert.ok(xml.includes('<Gather'))
  assert.ok(!xml.includes(customer.login))
  assert.equal((await customer.p({ op: 'callMe' })).status, 403)
  assert.equal((await customer.change({ op: 'connect', pid: 'tire' })).status, 200)
  const pair = await customer.p({ op: 'phoneCode', provider: 'tire' })
  assert.match(pair.code, /^\d{8}$/)
  async function signed(extra: Record<string, string>) {
    const form = { ...body, ...extra }
    headers['X-Twilio-Signature'] = twilio.getExpectedTwilioSignature(
      settings.delivery.twilioToken!,
      url,
      form,
    )
    return (await fetch(url, { method: 'POST', headers, body: new URLSearchParams(form) })).text()
  }
  assert.match(await signed({ Digits: pair.code }), /fr-FR/)
  assert.doesNotMatch(await signed({ Digits: pair.code, CallSid: 'CA' + 'c'.repeat(32) }), /<Gather/)
  assert.match(await signed({ SpeechResult: 'agent' }), /<Dial>/)
  assert.ok(
    (await customer.p({ op: 'overview' })).deliveries.some((d: any) => d.state === 'transfer_requested'),
  )
})
test('public receptionist answers approved catalogue questions, protects private records and scopes manager call activity', async () => {
  const originalOffice=settings.voiceOffice,originalDeliveryOffice=settings.delivery.voiceOffice
  const originalFlag=settings.delivery.publicReceptionist,originalLanguage=settings.delivery.voiceLanguage
  settings.voiceOffice=org;settings.delivery.voiceOffice=org;settings.delivery.publicReceptionist=true;settings.delivery.voiceLanguage='en-US'
  try {
    const url=settings.origin+'/hooks/twilio/voice'
    const body={AccountSid:settings.delivery.twilioSid!,To:settings.delivery.phone!,From:'+12125550101',CallSid:'CA'+'e'.repeat(32)}
    async function signed(extra:Record<string,string>={}){
      const form={...body,...extra}
      const result=await fetch(url,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','X-Twilio-Signature':twilio.getExpectedTwilioSignature(settings.delivery.twilioToken!,url,form)},body:new URLSearchParams(form)})
      assert.equal(result.status,200)
      return result.text()
    }
    assert.match(await signed(),/automated receptionist/)
    assert.match(await signed({SpeechResult:'services'}),/Repair/)
    assert.match(await signed({SpeechResult:'my appointment'}),/private information/)
    assert.doesNotMatch(await signed({Digits:'00000000'}),/<Gather/)
    assert.match(await signed({SpeechResult:'agent'}),/<Dial>/)
    const history=await manager.p({op:'receptionistOverview'})
    assert.equal(history.status,200)
    assert.equal(history.publicReceptionist,true)
    assert.ok(history.events.some((e:any)=>e.event==='transfer_requested'))
    assert.ok(history.events.some((e:any)=>e.event==='verification_required'))
    assert.ok(!JSON.stringify(history).includes(body.From))
    assert.equal((await outsider.p({op:'receptionistOverview'})).status,403)
  } finally {
    settings.voiceOffice=originalOffice;settings.delivery.voiceOffice=originalDeliveryOffice;settings.delivery.publicReceptionist=originalFlag;settings.delivery.voiceLanguage=originalLanguage
  }
})
test('a signed terminal callback wins a race with outbound call acceptance', async () => {
  const caller = await new Client().register("platform.caller")
  const enrolled = await caller.p({
    op: 'contact',
    channel: 'sms',
    address: '+12125550101',
    consent: true,
    calls: true,
  })
  assert.ok(enrolled.queued)
  let pin = ''
  await deliverBatch(app.db, box, settings.delivery, Date.now(), async (ch, to, text) => {
    if (ch === 'sms') pin = text.match(/\d{6}/)![0]
    return 'SM' + 'd'.repeat(32)
  })
  assert.equal((await caller.p({ op: 'verifyContact', channel: 'sms', code: pin })).status, 200)
  assert.ok((await caller.p({ op: 'callMe' })).queued)
  const sid = 'CA' + 'd'.repeat(32)
  let callbackStatus = 0
  await deliverBatch(app.db, box, settings.delivery, Date.now(), async (ch, to, text, id) => {
    const form = { AccountSid: settings.delivery.twilioSid!, CallSid: sid, CallStatus: 'completed' }
    const url = settings.origin + '/hooks/twilio/status?task=' + id
    const signature = twilio.getExpectedTwilioSignature(settings.delivery.twilioToken!, url, form)
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'X-Twilio-Signature': signature },
      body: new URLSearchParams(form),
    })
    callbackStatus = response.status
    return sid
  })
  assert.equal(callbackStatus, 200)
  assert.ok(
    (await caller.p({ op: 'overview' })).deliveries.some(
      (d: any) => d.channel === 'voice' && d.state === 'delivered',
    ),
  )
})
test('recovery replaces credentials, clears old sessions and cannot reuse a code', async () => {
  const r = await manager.p({ op: 'recovery' })
  assert.equal(r.status, 200)
  assert.equal(r.codes.length, 8)
  const oldCookie = manager.cookie,
    code = r.codes[0],
    password = randomBytes(24).toString('hex')
  const recovered = await manager.call('/api/account', {
    op: 'recover',
    login: manager.login,
    code,
    password,
  })
  assert.equal(recovered.status, 200)
  const session = await manager.call('/api/session')
  assert.equal(session.user.strong, false)
  assert.deepEqual(session.user.memberships, [])
  assert.equal(
    (await manager.call('/api/account', { op: 'recover', login: manager.login, code, password })).status,
    401,
  )
  manager.cookie = oldCookie
  assert.equal((await manager.call('/api/session')).user, null)
})
test('installable mobile assets use an offline page without private account caching', async () => {
  for (const path of [
    '/manifest.webmanifest',
    '/sw.js',
    '/offline.html',
    '/icon-192.png',
    '/icon-512.png',
    '/health/ready',
  ])
    assert.equal((await fetch(settings.origin + path)).status, 200)
  const manifest = await (await fetch(settings.origin + '/manifest.webmanifest')).json()
  assert.equal(manifest.display, 'standalone')
  assert.equal(manifest.short_name,'NEXUS')
  assert.equal(manifest.theme_color,'#0A0A0F')
  const sw = await (await fetch(settings.origin + '/sw.js')).text()
  assert.ok(sw.includes('nexus-offline-v15'))
  assert.ok(sw.includes("cache.add('/offline.html')"))
  assert.ok(!sw.includes('cache.put'))
})

test('optional local embedding retrieval adds semantic candidates and falls back on unavailable runtime', async()=>{
  const docs=[{id:'a',title:'Equipment',text:'Hydraulic repair guidance.'},{id:'b',title:'Reception',text:'Front desk telephone duties.'}]
  const settings={provider:'none' as const,model:'',url:'',embeddingModel:'test-fixture'}
  const result=await retrieveWithEmbeddings('machinery restoration',docs,[],settings,async(url,init)=>{
    assert.equal(url,'http://127.0.0.1:11434/api/embed')
    const body=JSON.parse(String(init?.body))
    assert.equal(body.input.length,3)
    return Response.json({embeddings:[[1,0],[1,0],[0,1]]})
  })
  assert.equal(result.denseAvailable,true)
  assert.equal(result.documents[0].id,'a')
  const fallback=await retrieveWithEmbeddings('telephone',docs,[],settings,async()=>new Response('',{status:503}))
  assert.equal(fallback.denseAvailable,false)
  assert.equal(fallback.documents[0].id,'b')
})

test('V3 persistent agent queue enforces dependencies, leases, recovery and tenant isolation', async () => {
  const {
    claimAgentTask,
    renewAgentLease,
    recoverExpiredTasks,
    completeAgentTask,
    failAgentTask,
    cancelMissionTasks,
  } = await import('../backend/agent-queue.ts')

  const missionId = randomUUID()
  const parentId = randomUUID()
  const childId = randomUUID()
  const now = Date.now()

  const tx = <T>(work: (q: import('../backend/db.ts').SQL) => Promise<T>) =>
    app.db.tx(async q => {
      await scope(q, manager.uid, org)
      return work(q)
    })

  await tx(async q => {
    await q(
      `INSERT INTO nexus_missions
       (id,office,created_by,objective,status,payload,created_at,updated_at)
       VALUES($1,$2,$3,$4,'queued',$5,$6,$6)`,
      [
        missionId, org, manager.uid,
        'V3 runtime integration test',
        box.seal('mission:' + missionId, '{}'),
        now,
      ],
    )

    for (const [id, agent] of [
      [parentId, 'research_analyst'],
      [childId, 'marketing_assistant'],
    ]) {
      await q(
        `INSERT INTO nexus_agent_tasks
         (id,mission_id,office,agent_id,task_type,
          idempotency_key,payload,available_at,
          created_at,updated_at)
         VALUES($1,$2,$3,$4,'research',$1,$5,$6,$6,$6)`,
        [
          id, missionId, org, agent,
          box.seal('agent-task:' + id, '{}'),
          now,
        ],
      )
    }

    await q(
      `INSERT INTO nexus_agent_dependencies
       (task_id,depends_on,mission_id,office)
       VALUES($1,$2,$3,$4)`,
      [childId, parentId, missionId, org],
    )
  })

  // Concurrent claims must not return the same task.
  const claims = await Promise.all([
    tx(q => claimAgentTask(q, org, 'worker-a', now, 1000)),
    tx(q => claimAgentTask(q, org, 'worker-b', now, 1000)),
  ])

  const claimed = claims.filter(Boolean)
  assert.equal(claimed.length, 1)

  const first = claimed[0]!
  assert.equal(first.id, parentId)

  // Child remains blocked by its dependency.
  assert.equal(
    await tx(q => claimAgentTask(q, org, 'worker-c', now)),
    null,
  )

  // Renew the current lease.
  assert.equal(
    await tx(q => renewAgentLease(
      q, org, parentId, first.lease_owner, now + 100, 1000
    )),
    true,
  )

  // Recover the task after lease expiration.
  assert.equal(
    await tx(q => recoverExpiredTasks(q, org, now + 1200)),
    1,
  )

  const second = await tx(q =>
    claimAgentTask(q, org, 'worker-recovery', now + 2200)
  )

  assert.ok(second)
  assert.equal(second.id, parentId)
  assert.equal(Number(second.attempts), 2)
  assert.notEqual(second.lease_owner, first.lease_owner)

  const result = box.seal(
    'agent-result:' + parentId,
    JSON.stringify({ answer: 'Verified research' }),
  )

  // Expired worker cannot overwrite results.
  assert.equal(
    await tx(q => completeAgentTask(
      q, org, parentId, first.lease_owner,
      result, now + 2300
    )),
    false,
  )

  // Current worker can complete the task.
  assert.equal(
    await tx(q => completeAgentTask(
      q, org, parentId, second.lease_owner,
      result, now + 2300
    )),
    true,
  )

  // Completed dependency unlocks the child.
  const child = await tx(q =>
    claimAgentTask(q, org, 'marketing-worker', now + 2400)
  )

  assert.ok(child)
  assert.equal(child.id, childId)

  // Retryable failure returns task to the queue.
  const failed = await tx(q => failAgentTask(
    q, org, childId, child.lease_owner,
    'provider_timeout', now + 2500, true
  ))

  assert.equal(failed?.status, 'retrying')

  // Retry cannot execute before its backoff.
  assert.equal(
    await tx(q =>
      claimAgentTask(q, org, 'early-worker', now + 2600)
    ),
    null,
  )

  // Non-managers cannot read private agent tasks.
  for (const user of [customer, outsider]) {
    await app.db.tx(async q => {
      await scope(q, user.uid, org)
      const rows = await q(
        'SELECT id FROM nexus_agent_tasks WHERE mission_id=$1',
        [missionId],
      )
      assert.equal(rows.length, 0)
    })
  }

  // Manager cancellation removes remaining work.
  await tx(async q => {
    await q(
      "UPDATE nexus_missions SET status='cancelled' WHERE id=$1 AND office=$2",
      [missionId, org],
    )
    assert.equal(
      await cancelMissionTasks(q, org, missionId, now + 3000),
      1,
    )
  })

  assert.equal(
    await tx(q =>
      claimAgentTask(q, org, 'cancelled-worker', now + 10000)
    ),
    null,
  )

  // Verify encrypted result persistence.
  await tx(async q => {
    const [saved] = await q(
      'SELECT result,status FROM nexus_agent_tasks WHERE id=$1',
      [parentId],
    )

    assert.equal(saved.status, 'completed')
    assert.equal(
      JSON.parse(box.open(
        'agent-result:' + parentId, saved.result
      )).answer,
      'Verified research',
    )
  })
})

test('V3 agent worker executes persistent tasks and encrypts results', async () => {
  const { runAgentWorker } = await import('../backend/agent-worker.ts')

  const missionId = randomUUID()
  const taskId = randomUUID()
  const now = Date.now()

  await app.db.tx(async q => {
    await scope(q, manager.uid, org)

    await q(
      `INSERT INTO nexus_missions
       (id,office,created_by,objective,status,payload,
        created_at,updated_at)
       VALUES($1,$2,$3,$4,'queued',$5,$6,$6)`,
      [
        missionId, org, manager.uid,
        'Autonomous worker validation',
        box.seal('mission:' + missionId, '{}'),
        now,
      ],
    )

    await q(
      `INSERT INTO nexus_agent_tasks
       (id,mission_id,office,agent_id,task_type,
        idempotency_key,payload,available_at,
        created_at,updated_at)
       VALUES($1,$2,$3,'research_analyst',
        'research',$1,$4,$5,$5,$5)`,
      [
        taskId, missionId, org,
        box.seal(
          'agent-task:' + taskId,
          JSON.stringify({
            objective: 'Analyze market opportunities',
          }),
        ),
        now,
      ],
    )
  })

  const context = {
    office: org,
    workerId: 'enterprise-worker-test',
    authorize: async (q: import('../backend/db.ts').SQL) => {
      await scope(q, manager.uid, org)
    },
  }

  let executions = 0

  const result = await runAgentWorker(
    app.db,
    box,
    context,
    async (task, signal) => {
      executions++

      assert.equal(task.id, taskId)
      assert.equal(task.agentId, 'research_analyst')
      assert.equal(signal.aborted, false)

      assert.deepEqual(task.payload, {
        objective: 'Analyze market opportunities',
      })

      return {
        findings: ['Market opportunity identified'],
        confidence: 0.95,
        source: 'simulated-test-executor',
      }
    },
  )

  assert.equal(result.status, 'completed')
  assert.equal(executions, 1)

  await app.db.tx(async q => {
    await scope(q, manager.uid, org)

    const [saved] = await q(
      `SELECT status,result,lease_owner,attempts
       FROM nexus_agent_tasks WHERE id=$1`,
      [taskId],
    )

    assert.equal(saved.status, 'completed')
    assert.equal(saved.lease_owner, null)
    assert.equal(Number(saved.attempts), 1)

    const output = JSON.parse(
      box.open('agent-result:' + taskId, saved.result)
    )

    assert.equal(output.confidence, 0.95)
    assert.equal(output.source, 'simulated-test-executor')
  })

  const idle = await runAgentWorker(
    app.db,
    box,
    context,
    async () => {
      assert.fail('Completed task must not execute again')
    },
  )

  assert.equal(idle.status, 'idle')
})

test('V3 mission grants enforce ownership, expiration and revocation', async () => {
  const {
    grantMissionExecution,
    authorizeMissionExecution,
    revokeMissionExecution,
  } = await import('../backend/agent-authorization.ts')

  const missionId = randomUUID()
  const now = Date.now()

  await app.db.tx(async q => {
    await scope(q, manager.uid, org)

    await q(
      `INSERT INTO nexus_missions
       (id,office,created_by,objective,status,payload,
        created_at,updated_at)
       VALUES($1,$2,$3,$4,'queued',$5,$6,$6)`,
      [
        missionId, org, manager.uid,
        'Secure delegation validation',
        box.seal('mission:' + missionId, '{}'),
        now,
      ],
    )
  })

  await assert.rejects(
    app.db.tx(async q => {
      await scope(q, manager.uid, org)
      await q(
        `INSERT INTO nexus_agent_grants
         (mission_id,office,granted_by,granted_at,expires_at)
         VALUES($1,$2,$3,$4,$5)`,
        [missionId, org, customer.uid, now, now + 60000],
      )
    }),
  )

  const grant = await app.db.tx(q =>
    grantMissionExecution(
      q, manager.uid, org, missionId, now, 60000
    )
  )

  assert.equal(grant.expiresAt, now + 60000)

  await app.db.tx(q =>
    authorizeMissionExecution(
      q, manager.uid, org, missionId, now + 1000
    )
  )

  await assert.rejects(
    app.db.tx(q =>
      authorizeMissionExecution(
        q, customer.uid, org, missionId, now + 1000
      )
    ),
  )

  await assert.rejects(
    app.db.tx(q =>
      authorizeMissionExecution(
        q, manager.uid, org, missionId, now + 60000
      )
    ),
  )

  const revoked = await app.db.tx(q =>
    revokeMissionExecution(
      q, manager.uid, org, missionId, now + 2000
    )
  )

  assert.equal(revoked, true)

  await assert.rejects(
    app.db.tx(q =>
      authorizeMissionExecution(
        q, manager.uid, org, missionId, now + 3000
      )
    ),
  )
})

test('V3 scheduler persists an authorized encrypted agent graph', async () => {
  const { scheduleMissionGraph } =
    await import('../backend/agent-scheduler.ts')

  const { grantMissionExecution } =
    await import('../backend/agent-authorization.ts')

  const missionId = randomUUID()
  const now = Date.now()

  await app.db.tx(async q => {
    await scope(q, manager.uid, org)

    await q(
      `INSERT INTO nexus_missions
       (id,office,created_by,objective,status,payload,
        created_at,updated_at)
       VALUES($1,$2,$3,$4,'queued',$5,$6,$6)`,
      [
        missionId, org, manager.uid,
        'Enterprise market intelligence',
        box.seal('mission:' + missionId, '{}'),
        now,
      ],
    )

    await grantMissionExecution(
      q, manager.uid, org, missionId, now
    )
  })

  const tasks = [
    {
      id: 'planner',
      agentId: 'project_management',
      taskType: 'planning',
      priority: 10,
      dependsOn: [],
      payload: { objective: 'Build market strategy' },
    },
    {
      id: 'research',
      agentId: 'research_analyst',
      taskType: 'research',
      priority: 8,
      dependsOn: ['planner'],
      payload: { objective: 'Research market trends' },
    },
    {
      id: 'analysis',
      agentId: 'business_analyst',
      taskType: 'analysis',
      priority: 8,
      dependsOn: ['planner'],
      payload: { objective: 'Analyze business performance' },
    },
    {
      id: 'critic',
      agentId: 'quality_assurance',
      taskType: 'evaluation',
      priority: 7,
      dependsOn: ['research', 'analysis'],
      payload: { objective: 'Validate findings' },
    },
    {
      id: 'writer',
      agentId: 'business_analyst',
      taskType: 'report',
      priority: 5,
      dependsOn: ['critic'],
      payload: { objective: 'Produce executive report' },
    },
  ]

  const result = await app.db.tx(q =>
    scheduleMissionGraph(
      q, box, manager.uid, org,
      missionId, tasks, now
    )
  )

  assert.equal(result.scheduled, 5)

  await app.db.tx(async q => {
    await scope(q, manager.uid, org)

    const rows = await q(
      `SELECT id,status,payload
       FROM nexus_agent_tasks
       WHERE mission_id=$1 AND office=$2`,
      [missionId, org],
    )

    assert.equal(rows.length, 5)

    for (const row of rows) {
      assert.equal(row.status, 'pending')
      assert.ok(
        JSON.parse(
          box.open('agent-task:' + row.id, row.payload)
        ).objective
      )
      assert.equal(row.payload.includes('objective'), false)
    }

    const dependencies = await q(
      `SELECT task_id,depends_on
       FROM nexus_agent_dependencies
       WHERE mission_id=$1 AND office=$2`,
      [missionId, org],
    )

    assert.equal(dependencies.length, 5)
  })

  await assert.rejects(
    app.db.tx(q =>
      scheduleMissionGraph(
        q, box, manager.uid, org,
        missionId, tasks, now
      )
    ),
    /mission_already_scheduled/,
  )

  await assert.rejects(
    app.db.tx(q =>
      scheduleMissionGraph(
        q, box, customer.uid, org,
        missionId, tasks, now
      )
    ),
  )
})

test('V3 scoped recovery never modifies another mission', async () => {
  const { recoverExpiredTasks, claimAgentTask } =
    await import('../backend/agent-queue.ts')

  const missionA = randomUUID()
  const missionB = randomUUID()
  const taskA = randomUUID()
  const taskB = randomUUID()
  const now = Date.now()

  await app.db.tx(async q => {
    await scope(q, manager.uid, org)

    for (const [missionId, taskId] of [
      [missionA, taskA],
      [missionB, taskB],
    ]) {
      await q(
        `INSERT INTO nexus_missions
         (id,office,created_by,objective,status,payload,
          created_at,updated_at)
         VALUES($1,$2,$3,$4,'queued',$5,$6,$6)`,
        [
          missionId, org, manager.uid,
          'Mission recovery isolation',
          box.seal('mission:' + missionId, '{}'),
          now,
        ],
      )

      await q(
        `INSERT INTO nexus_agent_tasks
         (id,mission_id,office,agent_id,task_type,
          idempotency_key,status,attempts,max_attempts,
          payload,lease_owner,lease_expires_at,
          available_at,created_at,updated_at)
         VALUES($1,$2,$3,'research_analyst','research',
          $4,'running',1,3,$5,$6,$7,$8,$8,$8)`,
        [
          taskId, missionId, org,
          missionId + ':recovery',
          box.seal('agent-task:' + taskId, '{}'),
          'expired-worker:' + taskId,
          now - 1000,
          now,
        ],
      )
    }

    const recovered = await recoverExpiredTasks(
      q, org, now, missionA
    )

    assert.equal(recovered, 1)

    const [a] = await q(
      `SELECT status,lease_owner
       FROM nexus_agent_tasks WHERE id=$1`,
      [taskA],
    )

    const [b] = await q(
      `SELECT status,lease_owner
       FROM nexus_agent_tasks WHERE id=$1`,
      [taskB],
    )

    assert.equal(a.status, 'retrying')
    assert.equal(a.lease_owner, null)

    assert.equal(b.status, 'running')
    assert.equal(b.lease_owner, 'expired-worker:' + taskB)

    const claimed = await claimAgentTask(
      q, org, 'scoped-worker',
      now + 2000, 60000, missionA
    )

    assert.equal(claimed?.id, taskA)
    assert.equal(claimed?.mission_id, missionA)
  })
})

test('V3 authorized agents collaborate through encrypted dependencies', async () => {
  const { grantMissionExecution, revokeMissionExecution } =
    await import('../backend/agent-authorization.ts')

  const { scheduleMissionGraph } =
    await import('../backend/agent-scheduler.ts')

  const { runAuthorizedAgentWorker } =
    await import('../backend/authorized-agent-worker.ts')

  const missionId = randomUUID()
  const now = Date.now()

  await app.db.tx(async q => {
    await scope(q, manager.uid, org)

    await q(
      `INSERT INTO nexus_missions
       (id,office,created_by,objective,status,payload,
        created_at,updated_at)
       VALUES($1,$2,$3,$4,'queued',$5,$6,$6)`,
      [
        missionId, org, manager.uid,
        'Analyze market opportunities',
        box.seal('mission:' + missionId, '{}'),
        now,
      ],
    )

    await grantMissionExecution(
      q, manager.uid, org, missionId, now
    )

    await scheduleMissionGraph(
      q, box, manager.uid, org, missionId,
      [
        {
          id: 'research',
          agentId: 'research_analyst',
          taskType: 'research',
          priority: 5,
          dependsOn: [],
          payload: { objective: 'Market research' },
        },
        {
          id: 'analysis',
          agentId: 'business_analyst',
          taskType: 'analysis',
          priority: 5,
          dependsOn: ['research'],
          payload: { objective: 'Analyze findings' },
        },
        {
          id: 'review',
          agentId: 'quality_assurance',
          taskType: 'review',
          priority: 5,
          dependsOn: ['analysis'],
          payload: { objective: 'Validate analysis' },
        },
      ],
      now,
    )
  })

  const context = {
    uid: manager.uid,
    office: org,
    missionId,
    workerId: 'authorized-test-worker',
  }

  const executed: string[] = []

  const executor: import(
    '../backend/authorized-agent-worker.ts'
  ).AuthorizedTaskExecutor = async task => {
    executed.push(task.taskType)

    if (task.taskType === 'research') {
      assert.equal(task.dependencies.length, 0)

      return {
        finding: 'Test market opportunity',
        source: 'simulated-test-executor',
      }
    }

    if (task.taskType === 'analysis') {
      assert.equal(task.dependencies.length, 1)

      assert.deepEqual(
        task.dependencies[0].result,
        {
          finding: 'Test market opportunity',
          source: 'simulated-test-executor',
        },
      )

      return {
        recommendation: 'Evaluate market expansion',
        confidence: 0.9,
      }
    }

    if (task.taskType === 'review') {
      assert.equal(task.dependencies.length, 1)

      assert.deepEqual(
        task.dependencies[0].result,
        {
          recommendation: 'Evaluate market expansion',
          confidence: 0.9,
        },
      )

      return {
        approved: true,
        source: 'simulated-test-executor',
      }
    }

    throw new Error('unexpected_task')
  }

  await assert.rejects(
    runAuthorizedAgentWorker(
      app.db, box,
      { ...context, uid: customer.uid },
      executor,
    ),
  )

  assert.equal(executed.length, 0)

  for (let i = 0; i < 3; i++) {
    const result = await runAuthorizedAgentWorker(
      app.db, box, context, executor
    )

    assert.equal(result.status, 'completed')
  }

  assert.deepEqual(executed, [
    'research', 'analysis', 'review',
  ])

  await assert.rejects(runAuthorizedAgentWorker(app.db, box, context, executor), /mission_authorization_invalid/)
  await app.db.tx(async q => {
    await scope(q, manager.uid, org)
    const [mission] = await q('SELECT status FROM nexus_missions WHERE id=$1', [missionId])
    assert.equal(mission.status, 'completed')
  })

  await app.db.tx(async q => {
    await scope(q, manager.uid, org)

    const rows = await q(
      `SELECT id,status,result
       FROM nexus_agent_tasks
       WHERE mission_id=$1 AND office=$2`,
      [missionId, org],
    )

    assert.equal(rows.length, 3)

    for (const row of rows) {
      assert.equal(row.status, 'completed')
      assert.ok(row.result)

      assert.doesNotThrow(() =>
        JSON.parse(
          box.open('agent-result:' + row.id, row.result)
        )
      )
    }

    await revokeMissionExecution(
      q, manager.uid, org, missionId, Date.now()
    )
  })

  await assert.rejects(
    runAuthorizedAgentWorker(
      app.db, box, context, executor
    ),
  )

  assert.equal(executed.length, 3)
})

test('V3 parallel workers execute independent agents without duplicate claims', async () => {
  const { grantMissionExecution } =
    await import('../backend/agent-authorization.ts')

  const { scheduleMissionGraph } =
    await import('../backend/agent-scheduler.ts')

  const { runAuthorizedAgentWorker } =
    await import('../backend/authorized-agent-worker.ts')

  const missionId = randomUUID()
  const now = Date.now()

  await app.db.tx(async q => {
    await scope(q, manager.uid, org)

    await q(
      `INSERT INTO nexus_missions
       (id,office,created_by,objective,status,payload,
        created_at,updated_at)
       VALUES($1,$2,$3,$4,'queued',$5,$6,$6)`,
      [
        missionId, org, manager.uid,
        'Parallel business intelligence',
        box.seal('mission:' + missionId, '{}'),
        now,
      ],
    )

    await grantMissionExecution(
      q, manager.uid, org, missionId, now
    )

    await scheduleMissionGraph(
      q, box, manager.uid, org, missionId,
      [
        {
          id: 'research',
          agentId: 'research_analyst',
          taskType: 'research',
          priority: 5,
          dependsOn: [],
          payload: {},
        },
        {
          id: 'marketing',
          agentId: 'marketing_assistant',
          taskType: 'marketing',
          priority: 5,
          dependsOn: [],
          payload: {},
        },
        {
          id: 'analysis',
          agentId: 'business_analyst',
          taskType: 'analysis',
          priority: 5,
          dependsOn: [],
          payload: {},
        },
        {
          id: 'review',
          agentId: 'quality_assurance',
          taskType: 'review',
          priority: 5,
          dependsOn: [
            'research', 'marketing', 'analysis',
          ],
          payload: {},
        },
      ],
      now,
    )
  })

  const executed: string[] = []
  const taskIds = new Set<string>()

  let active = 0
  let peakConcurrency = 0

  let release!: () => void

  const barrier = new Promise<void>(resolve => {
    release = resolve
  })

  const executor: import(
    '../backend/authorized-agent-worker.ts'
  ).AuthorizedTaskExecutor = async task => {
    assert.equal(taskIds.has(task.id), false)

    taskIds.add(task.id)
    executed.push(task.taskType)

    if (task.taskType === 'review') {
      assert.equal(task.dependencies.length, 3)

      assert.deepEqual(
        task.dependencies.map(d => d.taskType).sort(),
        ['analysis', 'marketing', 'research'],
      )

      return {
        validated: true,
        sources: 3,
      }
    }

    assert.equal(task.dependencies.length, 0)

    active++
    peakConcurrency = Math.max(
      peakConcurrency, active
    )

    if (active === 3) release()

    let timer: ReturnType<typeof setTimeout> | undefined

    try {
      await Promise.race([
        barrier,
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('parallel_timeout')),
            5000,
          )
        }),
      ])

      return {
        agent: task.agentId,
        finding: task.taskType,
        simulated: true,
      }
    } finally {
      clearTimeout(timer)
      active--
    }
  }

  const run = (workerId: string) =>
    runAuthorizedAgentWorker(
      app.db,
      box,
      {
        uid: manager.uid,
        office: org,
        missionId,
        workerId,
      },
      executor,
    )

  const results = await Promise.all([
    run('parallel-worker-1'),
    run('parallel-worker-2'),
    run('parallel-worker-3'),
    run('parallel-worker-4'),
  ])

  assert.equal(
    results.filter(r => r.status === 'completed').length,
    3,
  )

  assert.equal(
    results.filter(r => r.status === 'idle').length,
    1,
  )

  assert.equal(peakConcurrency, 3)
  assert.equal(taskIds.size, 3)
  assert.equal(executed.includes('review'), false)

  const review = await run('review-worker')

  assert.equal(review.status, 'completed')
  assert.equal(taskIds.size, 4)
  assert.equal(executed.at(-1), 'review')

  await app.db.tx(async q => {
    await scope(q, manager.uid, org)

    const rows = await q(
      `SELECT status,attempts
       FROM nexus_agent_tasks
       WHERE mission_id=$1 AND office=$2`,
      [missionId, org],
    )

    assert.equal(rows.length, 4)

    for (const row of rows) {
      assert.equal(row.status, 'completed')
      assert.equal(Number(row.attempts), 1)
    }
  })
})

test('V3 revocation during execution prevents agent result persistence', async () => {
  const {
    grantMissionExecution,
    revokeMissionExecution,
  } = await import('../backend/agent-authorization.ts')

  const { scheduleMissionGraph } =
    await import('../backend/agent-scheduler.ts')

  const { runAuthorizedAgentWorker } =
    await import('../backend/authorized-agent-worker.ts')

  const missionId = randomUUID()
  const now = Date.now()

  await app.db.tx(async q => {
    await scope(q, manager.uid, org)

    await q(
      `INSERT INTO nexus_missions
       (id,office,created_by,objective,status,payload,
        created_at,updated_at)
       VALUES($1,$2,$3,$4,'queued',$5,$6,$6)`,
      [
        missionId, org, manager.uid,
        'Runtime authorization revocation',
        box.seal('mission:' + missionId, '{}'),
        now,
      ],
    )

    await grantMissionExecution(
      q, manager.uid, org, missionId, now
    )

    await scheduleMissionGraph(
      q, box, manager.uid, org, missionId,
      [{
        id: 'research',
        agentId: 'research_analyst',
        taskType: 'research',
        priority: 5,
        dependsOn: [],
        payload: {},
      }],
      now,
    )
  })

  let executed = false
  let revoked = false

  const context = {
    uid: manager.uid,
    office: org,
    missionId,
    workerId: 'revocation-test-worker',
  }

  const result = await runAuthorizedAgentWorker(
    app.db, box, context,
    async () => {
      executed = true

      await app.db.tx(async q => {
        await scope(q, manager.uid, org)

        revoked = await revokeMissionExecution(
          q, manager.uid, org,
          missionId, Date.now()
        )
      })

      return {
        finding: 'Result must not be persisted',
      }
    },
  )

  assert.equal(executed, true)
  assert.equal(revoked, true)

  assert.equal(
    result.status,
    'authorization_or_execution_lost',
  )

  await app.db.tx(async q => {
    await scope(q, manager.uid, org)

    const [task] = await q(
      `SELECT status,result
       FROM nexus_agent_tasks
       WHERE mission_id=$1 AND office=$2`,
      [missionId, org],
    )

    assert.ok(task)
    assert.notEqual(task.status, 'completed')
    assert.equal(task.result, null)
  })

  await assert.rejects(
    runAuthorizedAgentWorker(
      app.db, box, context,
      async () => {
        throw new Error('must_not_execute')
      },
    ),
  )
})
