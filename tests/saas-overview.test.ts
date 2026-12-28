import test from 'node:test'
import assert from 'node:assert/strict'
import {proposedTiers,summarizeUsage} from '../lib/saas-overview.ts'
test('SaaS usage summary distinguishes measured zero from missing data',()=>{
  assert.deepEqual(summarizeUsage([{input_tokens:null,output_tokens:2,cost_usd:null}]),{responses:1,tokens:null,tokenRows:0,cost:null,pricedRows:0})
  assert.deepEqual(summarizeUsage([{input_tokens:'2',output_tokens:3,cost_usd:'0'},{input_tokens:1,output_tokens:4,cost_usd:'0.25'},{input_tokens:-1,output_tokens:2,cost_usd:''}]),{responses:3,tokens:10,tokenRows:2,cost:0.25,pricedRows:2})
})
test('commercial tier proposals are unique and contain no activated price',()=>{
  assert.equal(new Set(proposedTiers.map(t=>t.name)).size,4)
  assert.equal(proposedTiers.some(t=>'price' in t),false)
})
