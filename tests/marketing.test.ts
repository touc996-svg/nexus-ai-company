import test from 'node:test'
import assert from 'node:assert/strict'
import {generateMarketingDraft,segmentCount} from '../backend/marketing.ts'
import type {AIConfig} from '../backend/ai.ts'
const settings:AIConfig={provider:'ollama',model:'local',url:'http://127.0.0.1:11434/api/chat'}
const brief={name:'Test',goal:'Invite customers to learn more',channel:'email',segment:'qualified'} as const
test('marketing segments use actual aggregate counts',()=>{const rows=[{stage:'new',count:2},{stage:'qualified',count:3}];assert.equal(segmentCount('all',rows),5);assert.equal(segmentCount('qualified',rows),3);assert.equal(segmentCount('won',rows),0)})
test('marketing generation is local only and returns draft copy',async()=>{let calls=0;const request:typeof fetch=async(_url,init)=>{calls++;assert.equal(init?.redirect,'error');const body=JSON.parse(String(init?.body));assert.equal(body.stream,false);assert.equal(body.model,'local');return new Response(JSON.stringify({message:{content:'Learn more today.'}}))};assert.equal(await generateMarketingDraft(settings,brief,3,request),'Learn more today.');await assert.rejects(generateMarketingDraft({...settings,url:'https://example.com/api/chat'},brief,3,request));await assert.rejects(generateMarketingDraft({...settings,provider:'none'},brief,3,request));assert.equal(calls,1)})
