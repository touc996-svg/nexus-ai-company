import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { modelAnswer, type AIConfig } from '../backend/ai.ts'
import { executeMission } from '../backend/intelligence.ts'
import { openStore, scope } from '../backend/db.ts'
import { issue } from '../backend/accounts.ts'
import { vault } from '../backend/security.ts'

const settings: AIConfig = {provider:'gemini', model:'gemini-3.1-flash-lite', url:'https://provider.invalid/generateContent', key:'fixture-only', inputPricePerMillion:0, outputPricePerMillion:0}
const source={id:'fixture-authorized',title:'Hotel occupancy',text:'Hotel occupancy is 75 percent.'}
const response=(value:unknown, withThought=false)=>Response.json({
  candidates:[{content:{parts:[...(withThought?[{thought:true,text:'not public response'}]:[]),{text:JSON.stringify(value)}]}}],
  usageMetadata:{promptTokenCount:30,candidatesTokenCount:12,thoughtsTokenCount:4},
})

test('Gemini REST schema constrains the answer object, citations, and output types; thought parts are excluded and billed',async()=>{
  let usage:unknown
  const actual=await modelAnswer(settings,'Summarize hotel occupancy','en',{},[source],async(_url,init)=>{
    const config=JSON.parse(String(init?.body)).generationConfig
    assert.equal(config.responseMimeType,'application/json')
    assert.equal(config.responseJsonSchema.additionalProperties,false)
    assert.deepEqual(config.responseJsonSchema.required,['answer','citations','handoff'])
    assert.equal(config.responseJsonSchema.properties.handoff.type,'boolean')
    assert.equal(config.responseJsonSchema.properties.citations.maxItems,8)
    assert.deepEqual(config.responseJsonSchema.properties.citations.items.enum,[source.id])
    return response({answer:'The hotel occupancy is 75 percent.',citations:[source.id],handoff:false},true)
  },'',async value=>{usage=value})
  assert.equal(actual.answer,'The hotel occupancy is 75 percent.')
  assert.equal((usage as {outputTokens:number}).outputTokens,16)
  await assert.rejects(modelAnswer(settings,'test','en',{},[source],async()=>response({answer:'wrong',citations:[source.id],handoff:'false'})),/model_invalid_output/)
  await assert.rejects(modelAnswer(settings,'test','en',{},[source],async()=>response({answer:'wrong',citations:['other-tenant'],handoff:false})),/model_citation/)
})

test('Gemini Critic retries only once after malformed output, accounts for both calls, and waits for manager approval',async()=>{
  const db=await openStore(undefined,':memory:')
  const box=vault(randomBytes(32))
  const office='gemini-mission-fixture', missionId=randomUUID(), now=Date.now()
  try{
    const owner=await db.tx(async q=>{
      const [person]=await q("INSERT INTO people(login,display_box,password_hash) VALUES($1,'box','hash') RETURNING id",[randomUUID()])
      const uid=Number(person.id)
      await q('INSERT INTO organizations(id) VALUES($1)',[office])
      await q("INSERT INTO members(office,uid,role,active) VALUES($1,$2,'manager',true)",[office,uid])
      const cookie=await issue(q,uid,'',now,true)
      await scope(q,uid,office)
      await q("INSERT INTO knowledge(id,office,title,audience,payload,updated) VALUES($1,$2,$3,'staff',$4,$5)",[source.id,office,source.title,box.seal('knowledge:'+source.id,source.text),now])
      await q("INSERT INTO nexus_missions(id,office,created_by,objective,status,payload,created_at,updated_at) VALUES($1,$2,$3,$4,'queued',$5,$6,$6)",[missionId,office,uid,'Summarize hotel occupancy',box.seal('mission:'+missionId,'{}'),now])
      return {uid,cookie}
    })
    let calls=0, critiques=0
    const request:typeof fetch=async(_url,init)=>{
      calls++
      const payload=JSON.parse(String(init?.body))
      const question=JSON.parse(payload.contents[0].parts[0].text).question
      if(question.startsWith('Check the plan')){
        critiques++
        if(critiques===1)return response({answer:'Review',citations:[source.id],handoff:'false'})
        assert.match(question,/Return only one JSON object/)
      }
      return response({answer:'Authorized occupancy is 75 percent.',citations:[source.id],handoff:false})
    }
    const result=await executeMission(db,box,settings,request,owner.cookie,owner.uid,office,now,missionId,'Summarize hotel occupancy')
    assert.equal(result.status,'awaiting_approval')
    assert.equal(calls,6)
    assert.equal(critiques,2)
    const records=await db.tx(async q=>{
      await scope(q,owner.uid,office)
      return {usage:await q('SELECT count(*) AS n FROM nexus_cost_usage WHERE office=$1',[office]),events:await q("SELECT metadata,status FROM nexus_mission_events WHERE office=$1 AND mission_id=$2 AND agent='Critic Agent'",[office,missionId])}
    })
    assert.equal(Number(records.usage[0].n),6)
    assert.equal(records.events[0].status,'completed')
    assert.equal(JSON.parse(String(records.events[0].metadata)).attempts,2)
    const failedMissionId=randomUUID()
    await db.tx(async q=>{
      await scope(q,owner.uid,office)
      await q("INSERT INTO nexus_missions(id,office,created_by,objective,status,payload,created_at,updated_at) VALUES($1,$2,$3,$4,'queued',$5,$6,$6)",[failedMissionId,office,owner.uid,'Summarize hotel occupancy',box.seal('mission:'+failedMissionId,'{}'),now])
    })
    let badCalls=0
    await assert.rejects(executeMission(db,box,settings,async()=>{
      badCalls++
      return response({answer:'bad',citations:source.id,handoff:false})
    },owner.cookie,owner.uid,office,now,failedMissionId,'Summarize hotel occupancy'),/model_invalid_output/)
    assert.equal(badCalls,2)
    const failed=await db.tx(async q=>{
      await scope(q,owner.uid,office)
      return q("SELECT status FROM nexus_missions WHERE id=$1 AND office=$2",[failedMissionId,office])
    })
    assert.equal(failed[0].status,'failed')
  }finally{await db.close()}
})
