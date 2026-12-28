import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as crypto from 'node:crypto'
import {researchGapTools as t} from '../backend/singularity-research-gaps.ts'

test('event intake sorts freshness, deduplicates identical records and rejects conflicts and untrusted sources',()=>{
 const e=t.eventIntake.example.events[0]
 const result=t.eventIntake.execute({...t.eventIntake.example,events:[e,e,{...e,id:'e2',observedAt:100},{...e,id:'e3',source:'unlisted'},{...e,id:'e4',observedAt:1001}]})
 assert.equal(result.accepted.length,1);assert.equal(result.duplicates,1)
 assert.deepEqual(result.rejected,{stale_event:1,unregistered_source:1,future_event:1})
 assert.throws(()=>t.eventIntake.execute({...t.eventIntake.example,events:[e,{...e,headline:'changed'}]}),/event_id_conflict/)
})

test('federated summary suppresses revoked, small, and insufficient participant groups',()=>{
 const d=structuredClone(t.federatedSummary.example)
 assert.deepEqual(t.federatedSummary.execute(d).aggregate,{count:20,sum:400,mean:20})
 d.grants[0].revoked=true;assert.equal(t.federatedSummary.execute(d).aggregate,null)
 d.grants[0].revoked=false;d.summaries[0].count=4;assert.equal(t.federatedSummary.execute(d).aggregate,null)
 d.summaries[0].count=10;d.purpose='different';assert.equal(t.federatedSummary.execute(d).released,false)
})

test('cross-domain evaluation compares computed holdout predictions and rejects feature leakage',()=>{
 const r=t.crossDomainTransfer.execute(t.crossDomainTransfer.example)
 assert.equal(r.pooledAccuracy,1);assert.equal(r.baselineAccuracy,1);assert.equal(r.sourceAccuracy,1)
 const d=structuredClone(t.crossDomainTransfer.example);d.targetHoldout[0].vector=d.source[0].vector
 assert.throws(()=>t.crossDomainTransfer.execute(d),/holdout_feature_overlap/)
})

test('crypto inventory flags classical key agreement and performs local real post-quantum self-test where supported',()=>{
 const r=t.quantumInventory.execute(t.quantumInventory.example)
 assert.equal(r.findings[0].migrationReview,true);assert.equal(r.findings[1].migrationReview,false)
 let kemSupported=false
 try{(crypto.generateKeyPairSync as unknown as (type:string)=>unknown)('ml-kem-768');kemSupported=typeof (crypto as unknown as {encapsulate?:unknown}).encapsulate==='function'&&typeof (crypto as unknown as {decapsulate?:unknown}).decapsulate==='function'}catch{}
 if(kemSupported){assert.equal(r.selfTest.status,'executed');assert.equal(r.selfTest.available,true);assert.equal(r.selfTest.agreement,true);assert.equal(r.selfTest.tamperRejected,true)}
 else{assert.equal(r.selfTest.status,'unsupported_runtime');assert.equal(r.selfTest.agreement,false)}
 assert.throws(()=>t.quantumInventory.execute({inventory:[{id:'bad',purpose:'hash',primitive:'rsa-2048'}]}),/primitive_purpose_mismatch/)
})

test('synthetic healthcare fixture cross-checks patient and appointment references without clinical writes',()=>{
 const d=structuredClone(t.clinicalFixture.example)
 const r=t.clinicalFixture.execute(d);assert.equal(r.matchedMessages,1);assert.equal(r.patientCount,1)
 d.hl7[0]=d.hl7[0].replace('SYN-P1','SYN-P2')
 assert.throws(()=>t.clinicalFixture.execute(d),/hl7_fhir_reference_mismatch/)
 assert.throws(()=>t.clinicalFixture.execute({...t.clinicalFixture.example,synthetic:false}),/singularity_invalid_parameters/)
})

test('all research gap tools reject extra fields and pre-aborted execution',()=>{
 const c=new AbortController();c.abort()
 for(const x of Object.values(t)){assert.throws(()=>x.execute(x.example,c.signal),/cancelled/);assert.throws(()=>x.execute({...x.example,unexpected:true}),/singularity_invalid_parameters/)}
})
