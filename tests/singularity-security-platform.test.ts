import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash,generateKeyPairSync,sign} from 'node:crypto'
import {securityPlatformTools as tools} from '../backend/singularity-security-platform.ts'

const sha=(data:Buffer)=>createHash('sha256').update(data).digest('hex')
function signedFixture(approved=true,failed=false){
 const {publicKey,privateKey}=generateKeyPairSync('ed25519')
 const bytes=Buffer.from('safe release fixture')
 const second=Buffer.from('second fixture')
 // Deliberately provide artifacts and gates in noncanonical order.
 const manifest={
  id:'release-fixture',commit:'8'.repeat(40),approved,
  artifacts:[{id:'two',sha256:sha(second)},{id:'one',sha256:sha(bytes)}],
  gates:[{id:'unit',passed:true},{id:'integration',passed:!failed}]
 }
 const canonical=Buffer.from(JSON.stringify(['nexus-release-fixture-v1',manifest.id,manifest.commit,approved,
  [['one',sha(bytes)],['two',sha(second)]],[['integration',!failed],['unit',true]]
 ]))
 const pub=publicKey.export({format:'der',type:'spki'}) as Buffer
 return {syntheticFixture:true,expectedCommit:manifest.commit,requiredGates:['unit','integration'],trustedKeyFingerprint:sha(pub),
  publicKeyDer:pub.toString('base64'),signature:sign(null,canonical,privateKey).toString('base64'),manifest,
  artifacts:[{id:'one',base64:bytes.toString('base64')},{id:'two',base64:second.toString('base64')}]}
}
test('actual independent Ed25519 signature over release manifest and supplied bytes verifies against trusted fingerprint, commit, required gates',()=>{
 const input=signedFixture()
 const result=tools.signedReleaseReview.execute(input)
 assert.equal(result.signatureValid,true)
 assert.equal(result.verified,true)
 assert.deepEqual(result.findings,[])
 assert.equal(result.artifacts[0].sha256,input.manifest.artifacts[1].sha256)
 assert.equal(tools.signedReleaseReview.execute(tools.signedReleaseReview.example).verified,true)
})
test('release fixture rejects changed bytes, missing artifact, changed signed field, untrusted signer, unexpected commit and absent gate',()=>{
 const input=signedFixture()
 assert.ok(tools.signedReleaseReview.execute({...input,artifacts:[{id:'one',base64:Buffer.from('changed').toString('base64')},input.artifacts[1]]}).findings.includes('artifact_mismatch_or_unlisted:one'))
 assert.ok(tools.signedReleaseReview.execute({...input,artifacts:input.artifacts.slice(0,1)}).findings.includes('artifact_missing:two'))
 const tampered=tools.signedReleaseReview.execute({...input,manifest:{...input.manifest,approved:false}})
 assert.equal(tampered.signatureValid,false)
 assert.equal(tampered.verified,false)
 assert.ok(tools.signedReleaseReview.execute({...input,trustedKeyFingerprint:'0'.repeat(64)}).findings.includes('untrusted_signer_fingerprint'))
 assert.ok(tools.signedReleaseReview.execute({...input,expectedCommit:'1'.repeat(40)}).findings.includes('unexpected_commit'))
 assert.ok(tools.signedReleaseReview.execute({...input,requiredGates:['security']}).findings.includes('required_gate_not_passed:security'))
 assert.ok(tools.signedReleaseReview.execute(signedFixture(false)).findings.includes('signed_manifest_not_approved'))
 assert.ok(tools.signedReleaseReview.execute(signedFixture(true,true)).findings.includes('signed_gate_failed:integration'))
 assert.throws(()=>tools.signedReleaseReview.execute({...input,publicKeyDer:Buffer.alloc(44).toString('base64')}),/invalid_ed25519_material/)
 assert.throws(()=>tools.signedReleaseReview.execute({...input,artifacts:[...input.artifacts,input.artifacts[0]]}),/duplicate_fixture_id/)
 assert.throws(()=>tools.signedReleaseReview.execute({...input,signature:input.signature+'='}),/singularity_invalid_parameters/)
})
test('DLP masks recognized fixture tokens, emails, SSN, Luhn-valid card and complete/private-key prefix without returning the original secret spans',()=>{
 const text='email=demo@example.test token=fictional-abc Bearer made-up-bearer password="synthetic one" 4111 1111 1111 1111 123-45-6789 -----BEGIN PRIVATE KEY-----\nfictional bytes'
 const r=tools.dlpReview.execute({syntheticFixture:true,records:[{id:'sample',text,destination:'external',expectedSensitive:true}]})
 const record=r.records[0]
 assert.equal(record.sensitive,true)
 assert.equal(record.disposition,'block_external_fixture_egress')
 assert.ok(record.redactedText.includes('[REDACTED]'))
 for(const original of ['demo@example.test','fictional-abc','made-up-bearer','synthetic one','4111 1111 1111 1111','123-45-6789','fictional bytes']){
  assert.ok(!JSON.stringify(record).includes(original),original)
 }
 for(const category of ['email','credential_assignment','bearer_token','ssn','payment_card','private_key'])assert.ok(record.findings.some(f=>f.category===category),category)
})
test('DLP reports confusion counts and safe-review decisions; does not promise clearance for no-match cases',()=>{
 const r=tools.dlpReview.execute({syntheticFixture:true,records:[
  {id:'tp',text:'api-key=dummy-value',destination:'tenant_internal',expectedSensitive:true},
  {id:'tn',text:'ordinary status 4111 1111 1111 1112',destination:'external',expectedSensitive:false},
  {id:'fp',text:'fixture@example.test',destination:'public',expectedSensitive:false},
  {id:'fn',text:'p a s s w o r d: obfuscated',destination:'external',expectedSensitive:true}
 ]})
 assert.deepEqual(r.fixtureMetrics,{labeled:4,truePositive:1,trueNegative:1,falsePositive:1,falseNegative:1,precision:.5,recall:.5})
 assert.equal(r.records[0].disposition,'redact_for_review')
 assert.equal(r.records[1].disposition,'no_recognized_pattern_review_required')
 assert.equal(r.records[2].disposition,'block_external_fixture_egress')
 assert.equal(r.records[3].disposition,'no_recognized_pattern_review_required')
})
test('security event triage correlates within tenant, subject, ordered time window and linked evidence only',()=>{
 const input={syntheticFixture:true,windowMinutes:5,threshold:2,events:[
  {id:'success',tenant:'alpha',subject:'same',atMinute:4,kind:'auth_success'},
  {id:'failure-1',tenant:'alpha',subject:'same',atMinute:1,kind:'auth_failed'},
  {id:'failure-2',tenant:'alpha',subject:'same',atMinute:2,kind:'auth_failed'},
  {id:'other-tenant',tenant:'beta',subject:'same',atMinute:3,kind:'auth_failed'},
  {id:'other-success',tenant:'beta',subject:'same',atMinute:4,kind:'auth_success'},
  {id:'aged',tenant:'alpha',subject:'same',atMinute:30,kind:'auth_success'},
  {id:'prompt',tenant:'beta',subject:'other',atMinute:30,kind:'prompt_override'}
 ],expected:[
  {tenant:'alpha',subject:'same',rule:'auth_burst'},
  {tenant:'alpha',subject:'same',rule:'success_after_auth_burst'}
 ]}
 const result=tools.incidentCorrelation.execute(input)
 assert.equal(result.processedEvents,7)
 assert.equal(result.cases.length,3)
 assert.deepEqual(result.cases.find(c=>c.rule==='success_after_auth_burst')?.evidenceIds,['failure-1','failure-2','success'])
 assert.deepEqual(result.fixtureMetrics,{truePositive:2,falsePositive:1,falseNegative:0,precision:2/3,recall:1})
 assert.throws(()=>tools.incidentCorrelation.execute({...input,events:[...input.events,input.events[0]]}),/duplicate_fixture_id/)
})
test('incident triage does not infer a causal success or escalation from evidence at the same timestamp',()=>{
 const result=tools.incidentCorrelation.execute({syntheticFixture:true,windowMinutes:5,threshold:2,events:[
  {id:'a',tenant:'t',subject:'same',atMinute:1,kind:'permission_denied'},
  {id:'b',tenant:'t',subject:'same',atMinute:2,kind:'permission_denied'},
  {id:'c',tenant:'t',subject:'same',atMinute:2,kind:'privilege_granted'},
  {id:'d',tenant:'t',subject:'same',atMinute:3,kind:'privilege_granted'}
 ]})
 assert.deepEqual(result.cases.map(c=>[c.rule,c.evidenceIds]),[['permission_burst',['a','b']],['privilege_after_denial',['a','b','d']]])
})
test('policy preview enforces tenant, revocation, action grant, step-up, external restrictions and deny precedence independently of allow rules',()=>{
 const principal={id:'synthetic-manager',tenant:'alpha',role:'manager',active:true,revoked:false,grantedActions:['read','export','deploy']}
 const resource={id:'synthetic-record',tenant:'alpha',classification:'internal'}
 const base={principal,resource,action:'read',freshMfa:true,external:false}
 const requests=[
  {id:'ok',...base,expected:'allow'},
  {id:'tenant',...base,resource:{...resource,tenant:'beta'},expected:'deny'},
  {id:'revoked',...base,principal:{...principal,revoked:true},expected:'deny'},
  {id:'no-grant',...base,principal:{...principal,grantedActions:[]},expected:'deny'},
  {id:'restricted',...base,resource:{...resource,classification:'restricted'},freshMfa:false,expected:'deny'},
  {id:'deny',...base,action:'deploy',expected:'deny'},
  {id:'external-no-mfa',...base,action:'export',external:true,freshMfa:false,expected:'deny'},
  {id:'external-ok',...base,action:'export',external:true,expected:'allow'},
  {id:'default',...base,principal:{...principal,role:'service'},expected:'deny'}
 ]
 const rules=[
  {id:'allow',effect:'allow',roles:['manager'],actions:['read','deploy','export'],classifications:['internal','restricted'],requiresFreshMfa:false,allowExternal:true},
  {id:'deny',effect:'deny',roles:['manager'],actions:['deploy'],classifications:['internal']}
 ]
 const r=tools.policyPreview.execute({syntheticFixture:true,version:'v1',rules,requests})
 assert.equal(r.fixtureEvaluation.matched,requests.length)
 assert.deepEqual(r.fixtureEvaluation.mismatches,[])
 assert.deepEqual(r.results.find(x=>x.id==='tenant')?.mandatoryDenials,['cross_tenant'])
 assert.deepEqual(r.results.find(x=>x.id==='deny')?.denyRules,['deny'])
 assert.equal(r.results.find(x=>x.id==='deny')?.reason,'explicit_deny')
 assert.equal(r.results.find(x=>x.id==='default')?.reason,'default_deny')
})
test('all new tools reject extra keys, abort, invalid fixture consent and duplicate identifiers',()=>{
 const controller=new AbortController();controller.abort()
 for(const t of Object.values(tools)){
  assert.throws(()=>t.execute(t.example,controller.signal),/cancelled/)
  assert.throws(()=>t.execute({...t.example,unsafeOption:'invalid'}),/singularity_invalid_parameters/)
  assert.throws(()=>t.execute({...t.example,syntheticFixture:false}),/singularity_invalid_parameters/)
 }
 assert.throws(()=>tools.policyPreview.execute({...tools.policyPreview.example,rules:[tools.policyPreview.example.rules[0],tools.policyPreview.example.rules[0]]}),/duplicate_fixture_id/)
 assert.throws(()=>tools.dlpReview.execute({syntheticFixture:true,records:[{id:'oversize',text:'x'.repeat(2049),destination:'internal'}]}),/singularity_invalid_parameters/)
})
