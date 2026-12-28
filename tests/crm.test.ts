import {test} from 'node:test'
import assert from 'node:assert/strict'
import {leadScore} from '../backend/crm.ts'
test('CRM score is deterministic and bounded',()=>{
 const base={name:'Test',email:'',company:'',notes:'',interest:0,budgetConfirmed:false,decisionMaker:false}
 assert.equal(leadScore(base),0)
 assert.equal(leadScore({...base,interest:3,budgetConfirmed:true,decisionMaker:true}),100)
 assert.equal(leadScore({...base,interest:2,budgetConfirmed:true}),60)
})
