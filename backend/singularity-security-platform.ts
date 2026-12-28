import {createHash,createPublicKey,verify} from 'node:crypto'
import {z} from 'zod'
import {requireAccess} from './db.ts'

const id=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/).refine(v=>!['prototype','constructor','__proto__'].includes(v))
const sha256=z.string().regex(/^[a-f0-9]{64}$/)
const commit=z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/)
const sha=(bytes:Buffer|string)=>createHash('sha256').update(bytes).digest('hex')
const cmp=(a:string,b:string)=>a<b?-1:a>b?1:0
const check=(signal?:AbortSignal)=>requireAccess(!signal?.aborted,'cancelled',409)
const unique=(ids:string[])=>requireAccess(new Set(ids).size===ids.length,'duplicate_fixture_id',400)
function tool<S extends z.ZodType,R>(label:string,capabilityIds:number[],schema:S,example:z.input<S>,run:(data:z.output<S>,signal?:AbortSignal)=>R){
 return {label,capabilityIds,schema,example,execute(raw:unknown,signal?:AbortSignal){check(signal);const p=schema.safeParse(raw);requireAccess(p.success,'singularity_invalid_parameters',400);const result=run(p.data,signal);check(signal);return result}}
}

/** Strict byte encoding: no permissive decoder aliases, whitespace or oversized data. */
const b64=(limit:number)=>z.string().min(4).max(Math.ceil(limit/3)*4).refine(v=>{
 if(!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(v))return false
 const bytes=Buffer.from(v,'base64')
 return bytes.length<=limit&&bytes.toString('base64')===v
},'Invalid or oversized canonical base64')
const manifestSchema=z.object({
 id,commit,approved:z.boolean(),
 artifacts:z.array(z.object({id,sha256}).strict()).min(1).max(12),
 gates:z.array(z.object({id,passed:z.boolean()}).strict()).min(1).max(30)
}).strict()
const signedReleaseSchema=z.object({
 syntheticFixture:z.literal(true),
 expectedCommit:commit,trustedKeyFingerprint:sha256,
 requiredGates:z.array(id).min(1).max(30),
 publicKeyDer:b64(44),signature:b64(64),
 manifest:manifestSchema,
 artifacts:z.array(z.object({id,base64:b64(4096)}).strict()).min(1).max(12)
}).strict()
function releaseReview(input:z.output<typeof signedReleaseSchema>,signal?:AbortSignal){
 const {manifest}=input
 unique(manifest.artifacts.map(a=>a.id));unique(manifest.gates.map(g=>g.id));unique(input.artifacts.map(a=>a.id));unique(input.requiredGates)
 const pub=Buffer.from(input.publicKeyDer,'base64'),signature=Buffer.from(input.signature,'base64')
 // Fixed DER Ed25519 SPKI prefix; avoids unrelated or overly complex key formats.
 requireAccess(pub.length===44&&pub.subarray(0,12).equals(Buffer.from('302a300506032b6570032100','hex'))&&signature.length===64,'invalid_ed25519_material',400)
 const key=createPublicKey({key:pub,format:'der',type:'spki'})
 requireAccess(key.asymmetricKeyType==='ed25519','invalid_ed25519_material',400)
 const descriptors=[...manifest.artifacts].sort((a,b)=>cmp(a.id,b.id))
 const gates=[...manifest.gates].sort((a,b)=>cmp(a.id,b.id))
 // Domain separation and unambiguous array serialization. Signer must sign precisely this payload.
 const message=Buffer.from(JSON.stringify(['nexus-release-fixture-v1',manifest.id,manifest.commit,manifest.approved,descriptors.map(a=>[a.id,a.sha256]),gates.map(g=>[g.id,g.passed])]))
 const fingerprint=sha(pub),signatureValid=verify(null,message,key,signature)
 const artifacts=input.artifacts.map(a=>{check(signal);const bytes=Buffer.from(a.base64,'base64');return {id:a.id,bytes:bytes.length,sha256:sha(bytes)}})
 const findings:string[]=[]
 if(!signatureValid)findings.push('invalid_manifest_signature')
 if(fingerprint!==input.trustedKeyFingerprint)findings.push('untrusted_signer_fingerprint')
 if(manifest.commit!==input.expectedCommit)findings.push('unexpected_commit')
 if(!manifest.approved)findings.push('signed_manifest_not_approved')
 for(const gate of gates)if(!gate.passed)findings.push('signed_gate_failed:'+gate.id)
 for(const gate of input.requiredGates)if(!gates.some(g=>g.id===gate&&g.passed))findings.push('required_gate_not_passed:'+gate)
 for(const a of artifacts)if(!descriptors.some(d=>d.id===a.id&&d.sha256===a.sha256))findings.push('artifact_mismatch_or_unlisted:'+a.id)
 for(const d of descriptors)if(!artifacts.some(a=>a.id===d.id))findings.push('artifact_missing:'+d.id)
 return {verified:findings.length===0,disposition:findings.length?'blocked_by_fixture_checks':'eligible_for_independent_release_review',signatureValid,manifestDigest:sha(message),signerFingerprint:fingerprint,commit:manifest.commit,artifacts,findings,limitations:'Cryptographic verification of supplied fixture bytes, Ed25519 key, approvals and gate statements only. Caller must independently pin the trusted fingerprint, commit and required gates. Does not run CI, inspect Git, prove actual reviewers or authorize any release, push or deployment.'}
}
// Public test key and detached signature only; corresponding private key was discarded.
const releaseExample={
 syntheticFixture:true as const,
 manifest:{id:'fixture-release',commit:'1'.repeat(40),approved:true,artifacts:[{id:'fixture-artifact',sha256:'b3cdd724c221e3d42665073a206a6a7182b2c716f52207034d67e9915dbf45ef'}],gates:[{id:'unit',passed:true}]},
 artifacts:[{id:'fixture-artifact',base64:'TkVYVVMgc3ludGhldGljIHJlbGVhc2UgZml4dHVyZSBvbmx5'}],
 expectedCommit:'1'.repeat(40),trustedKeyFingerprint:'1ff8219140a1488d5e1e0ff7d9bb0e19aa0daf156b0097dc8e135fb5a23f4257',
 publicKeyDer:'MCowBQYDK2VwAyEA9aC+n0k/Bl5hAqKGf5me+qhEOWYqflgY+WHwYuihWWw=',signature:'OGE4wo4ygV/IBACROnvFuxTryre9oW79zF+qS8pvkgD+qktB3IGLaEPN5MdYB0OaKltPZvw+v+v0NXryqd92DQ==',
 requiredGates:['unit']
}

/** Fixed bounded sensitive-data detectors; no user-supplied regex or external transfer. */
const dlpSchema=z.object({
 syntheticFixture:z.literal(true),
 records:z.array(z.object({id,text:z.string().max(2048),destination:z.enum(['tenant_internal','external','public']),expectedSensitive:z.boolean().optional()}).strict()).min(1).max(20)
}).strict()
type Category='credential_assignment'|'bearer_token'|'private_key'|'email'|'ssn'|'payment_card'
type Span={start:number;end:number;category:Category}
function luhn(text:string){
 const digits=text.replace(/[ -]/g,'')
 if(digits.length<13||digits.length>19||/^([0-9])\1+$/.test(digits))return false
 let total=0
 for(let i=digits.length-1;i>=0;i--){let n=Number(digits[i]);if((digits.length-1-i)%2===1){n*=2;if(n>9)n-=9}total+=n}
 return total%10===0
}
function sensitiveSpans(text:string,signal?:AbortSignal){
 const spans:Span[]=[]
 const scan=(category:Category,regex:RegExp,accept?:(v:string)=>boolean)=>{
  for(const m of text.matchAll(regex)){check(signal);if(!accept||accept(m[0]))spans.push({start:m.index!,end:m.index!+m[0].length,category})}
 }
 scan('private_key',/-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----[\s\S]*?(?:-----END (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----|$)/g)
 scan('credential_assignment',/\b(?:password|passwd|secret|token|api[_ -]?key|private[_ -]?key|client[_ -]?secret)\s*[:=]\s*(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s,;]+)/gi)
 scan('bearer_token',/\bbearer\s+[^\s,;]+/gi)
 scan('email',/\b[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}\b/g)
 scan('ssn',/\b\d{3}-\d{2}-\d{4}\b/g)
 // Try bounded prefixes at numeric group boundaries. A following separate
 // numeric identifier must not hide a preceding valid card.
 for(const match of text.matchAll(/(?<!\d)(?=\d)/g)){
  check(signal);const start=match.index!,tail=text.slice(start,start+38)
  for(let digits=19;digits>=13;digits--){
   const candidate=new RegExp('^\\d(?:[ -]?\\d){'+(digits-1)+'}(?!\\d)').exec(tail)?.[0]
   if(candidate&&luhn(candidate)){spans.push({start,end:start+candidate.length,category:'payment_card'});break}
  }
 }
 return spans.sort((a,b)=>a.start-b.start||a.end-b.end||cmp(a.category,b.category))
}
function redactText(text:string,spans:Span[]){
 let cursor=0,out=''
 // Merge overlapping matches; never expose part of a longer recognized secret.
 for(let i=0;i<spans.length;i++){
  const start=spans[i].start;let end=spans[i].end
  while(i+1<spans.length&&spans[i+1].start<=end){i++;end=Math.max(end,spans[i].end)}
  out+=text.slice(cursor,start)+'[REDACTED]';cursor=end
 }
 return out+text.slice(cursor)
}
function dlpReview(input:z.output<typeof dlpSchema>,signal?:AbortSignal){
 unique(input.records.map(r=>r.id))
 let tp=0,tn=0,fp=0,fn=0
 const records=input.records.map(r=>{
  check(signal)
  const spans=sensitiveSpans(r.text,signal),sensitive=spans.length>0
  if(r.expectedSensitive!==undefined){if(sensitive){if(r.expectedSensitive)tp++;else fp++}else if(r.expectedSensitive)fn++;else tn++}
  const findings=new Map<Category,number>()
  for(const s of spans)findings.set(s.category,(findings.get(s.category)||0)+1)
  // Return redacted synthetic data for local review, not raw matches, digests or an external egress approval.
  return {id:r.id,destination:r.destination,sensitive,disposition:r.destination!=='tenant_internal'&&sensitive?'block_external_fixture_egress':sensitive?'redact_for_review':'no_recognized_pattern_review_required',findings:[...findings].map(([category,count])=>({category,count})),redactedText:redactText(r.text,spans)}
 })
 return {records,fixtureMetrics:{labeled:tp+tn+fp+fn,truePositive:tp,trueNegative:tn,falsePositive:fp,falseNegative:fn,precision:tp+fp?tp/(tp+fp):null,recall:tp+fn?tp/(tp+fn):null},limitations:'Recognizes only declared text patterns on synthetic inputs; unrecognized or obfuscated secrets and false positives are possible. Do not submit real secrets. Redacted fixture output is not proof of safe disclosure. No connector interception, actual egress or authorization to transfer data.'}
}

const secEventKinds=['auth_failed','auth_success','permission_denied','privilege_granted','suspicious_egress','prompt_override','replay_denied'] as const
const eventSchema=z.object({id,tenant:id,subject:id,atMinute:z.number().int().min(0).max(10080),kind:z.enum(secEventKinds)}).strict()
const alertRules=['auth_burst','success_after_auth_burst','permission_burst','egress_review','prompt_override_review','replay_review','privilege_after_denial'] as const
type Rule=typeof alertRules[number]
const incidentSchema=z.object({
 syntheticFixture:z.literal(true),windowMinutes:z.number().int().min(1).max(120),threshold:z.number().int().min(2).max(20),
 events:z.array(eventSchema).min(1).max(200),
 expected:z.array(z.object({tenant:id,subject:id,rule:z.enum(alertRules)}).strict()).max(100).optional()
}).strict()
function incidentCorrelation(input:z.output<typeof incidentSchema>,signal?:AbortSignal){
 unique(input.events.map(e=>e.id))
 const sorted=[...input.events].sort((a,b)=>a.atMinute-b.atMinute||cmp(a.id,b.id))
 const groups=new Map<string,typeof sorted>(),alerts=new Map<string,{tenant:string;subject:string;rule:Rule;severity:'review'|'high';evidenceIds:string[];firstMinute:number;lastMinute:number}>()
 const emit=(e:typeof sorted[number],rule:Rule,severity:'review'|'high',evidence:typeof sorted)=>{
  const k=JSON.stringify([e.tenant,e.subject,rule]),prev=alerts.get(k)
  if(prev){prev.evidenceIds=[...new Set([...prev.evidenceIds,...evidence.map(x=>x.id)])];prev.lastMinute=e.atMinute}
  else alerts.set(k,{tenant:e.tenant,subject:e.subject,rule,severity,evidenceIds:evidence.map(x=>x.id),firstMinute:e.atMinute,lastMinute:e.atMinute})
 }
 for(const e of sorted){
  check(signal)
  const k=JSON.stringify([e.tenant,e.subject]),history=(groups.get(k)||[]).filter(p=>e.atMinute-p.atMinute<=input.windowMinutes)
  // Timestamp ties are not causal: only strictly earlier events establish a prior success/privilege sequence.
  const earlier=history.filter(p=>p.atMinute<e.atMinute)
  const previousAuth=earlier.filter(p=>p.kind==='auth_failed'),previousDenials=earlier.filter(p=>p.kind==='permission_denied')
  history.push(e);groups.set(k,history)
  const auth=history.filter(p=>p.kind==='auth_failed'),denials=history.filter(p=>p.kind==='permission_denied')
  if(e.kind==='auth_failed'&&auth.length>=input.threshold)emit(e,'auth_burst','review',auth)
  if(e.kind==='auth_success'&&previousAuth.length>=input.threshold)emit(e,'success_after_auth_burst','high',[...previousAuth,e])
  if(e.kind==='permission_denied'&&denials.length>=input.threshold)emit(e,'permission_burst','review',denials)
  if(e.kind==='privilege_granted'&&previousDenials.length>=input.threshold)emit(e,'privilege_after_denial','high',[...previousDenials,e])
  if(e.kind==='suspicious_egress')emit(e,'egress_review','high',[e])
  if(e.kind==='prompt_override')emit(e,'prompt_override_review','review',[e])
  if(e.kind==='replay_denied')emit(e,'replay_review','review',[e])
 }
 const cases=[...alerts.values()]
 let fixtureMetrics=null
 if(input.expected!==undefined){
  const expected=input.expected.map(e=>JSON.stringify([e.tenant,e.subject,e.rule]));unique(expected)
  const detected=[...alerts.keys()],target=new Set(expected),tp=detected.filter(k=>target.has(k)).length,fp=detected.length-tp,fn=expected.length-tp
  fixtureMetrics={truePositive:tp,falsePositive:fp,falseNegative:fn,precision:tp+fp?tp/(tp+fp):null,recall:tp+fn?tp/(tp+fn):null}
 }
 return {processedEvents:sorted.length,cases,fixtureMetrics,recommendation:cases.length?'Review linked evidence; seek authorized human approval before any account, access or system change.':'No rule triggered in the supplied fixture; not evidence of safety.',limitations:'Synthetic event-code correlation only, partitioned by supplied tenant and subject. No actual incident sensor, prompt classification, identity verification, active containment, network or production audit mutation.'}
}

const role=z.enum(['viewer','engineer','manager','service'])
const action=z.enum(['read','compute','write','export','deploy','connector_call'])
const classification=z.enum(['public','internal','confidential','restricted'])
const ruleBase={id,roles:z.array(role).min(1).max(4),actions:z.array(action).min(1).max(6),classifications:z.array(classification).min(1).max(4)}
const policyRule=z.discriminatedUnion('effect',[
 z.object({...ruleBase,effect:z.literal('deny')}).strict(),
 z.object({...ruleBase,effect:z.literal('allow'),requiresFreshMfa:z.boolean(),allowExternal:z.boolean()}).strict()
])
const policySchema=z.object({
 syntheticFixture:z.literal(true),version:id,
 rules:z.array(policyRule).min(1).max(30),
 requests:z.array(z.object({
  id,principal:z.object({id,tenant:id,role,active:z.boolean(),revoked:z.boolean(),grantedActions:z.array(action).max(6)}).strict(),
  resource:z.object({id,tenant:id,classification}).strict(),
  action,freshMfa:z.boolean(),external:z.boolean(),expected:z.enum(['allow','deny']).optional()
 }).strict()).min(1).max(50)
}).strict()
function policyPreview(input:z.output<typeof policySchema>,signal?:AbortSignal){
 unique(input.rules.map(r=>r.id));unique(input.requests.map(r=>r.id))
 for(const r of input.rules){unique(r.roles);unique(r.actions);unique(r.classifications)}
 const results=input.requests.map(r=>{
  check(signal);unique(r.principal.grantedActions)
  const matches=input.rules.filter(p=>p.roles.includes(r.principal.role)&&p.actions.includes(r.action)&&p.classifications.includes(r.resource.classification))
  const denied=matches.filter(p=>p.effect==='deny').map(p=>p.id).sort()
  const allowed=matches.filter(p=>p.effect==='allow'&&(!p.requiresFreshMfa||r.freshMfa)&&(!r.external||p.allowExternal)).map(p=>p.id).sort()
  const mandatoryDenials=[]
  if(r.principal.tenant!==r.resource.tenant)mandatoryDenials.push('cross_tenant')
  if(!r.principal.active||r.principal.revoked)mandatoryDenials.push('inactive_or_revoked')
  if(!r.principal.grantedActions.includes(r.action))mandatoryDenials.push('missing_action_grant')
  if((r.resource.classification==='restricted'||r.external||r.action==='deploy')&&!r.freshMfa)mandatoryDenials.push('fresh_mfa_required')
  const decision: 'allow'|'deny'=mandatoryDenials.length||denied.length||!allowed.length?'deny':'allow'
  return {id:r.id,decision,mandatoryDenials,denyRules:denied,eligibleAllowRules:allowed,reason:mandatoryDenials.length?'mandatory_boundary_deny':denied.length?'explicit_deny':!allowed.length?'default_deny':'eligible_allow',...(r.expected!==undefined?{expected:r.expected,expectationMatched:r.expected===decision}:{})}
 })
 const labeled=results.filter(r=>r.expected!==undefined),mismatches=labeled.filter(r=>!r.expectationMatched).map(r=>r.id)
 return {policyVersion:input.version,results,fixtureEvaluation:{labeled:labeled.length,matched:labeled.length-mismatches.length,mismatches},limitations:'Pure policy decision preview for caller-declared synthetic principals, grants and MFA. Does not authenticate identities, verify MFA freshness, publish or override a policy, grant access or authorize any real action. Real per-request gates remain unchanged.'}
}

export const securityPlatformTools={
 signedReleaseReview:tool('Signed release manifest and artifact byte verification',[85,90,96,100],signedReleaseSchema,releaseExample,releaseReview),
 dlpReview:tool('Sensitive pattern redaction and fixture egress review',[94,162],dlpSchema,{syntheticFixture:true,records:[{id:'example',text:'Contact demo@example.test; token=fictional-token',destination:'external',expectedSensitive:true},{id:'public-example',text:'Synthetic public status',destination:'public',expectedSensitive:false}]},dlpReview),
 incidentCorrelation:tool('Synthetic security event correlation and evidence triage',[7,32,91,162],incidentSchema,{syntheticFixture:true,windowMinutes:10,threshold:2,events:[{id:'one',tenant:'example-tenant',subject:'example-agent',atMinute:1,kind:'auth_failed'},{id:'two',tenant:'example-tenant',subject:'example-agent',atMinute:2,kind:'auth_failed'},{id:'three',tenant:'example-tenant',subject:'example-agent',atMinute:3,kind:'auth_success'}]},incidentCorrelation),
 policyPreview:tool('Authorization policy deny-precedence fixture evaluator',[62,89,150,162],policySchema,{syntheticFixture:true,version:'fixture-policy-v1',rules:[{id:'read-internal',effect:'allow',roles:['manager'],actions:['read'],classifications:['internal'],requiresFreshMfa:false,allowExternal:false}],requests:[{id:'same-tenant',principal:{id:'fixture-manager',tenant:'fixture-tenant',role:'manager',active:true,revoked:false,grantedActions:['read']},resource:{id:'fixture-record',tenant:'fixture-tenant',classification:'internal'},action:'read',freshMfa:false,external:false,expected:'allow'}]},policyPreview)
}
