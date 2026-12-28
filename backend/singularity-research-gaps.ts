import {createHash,generateKeyPairSync,diffieHellman,hkdfSync,timingSafeEqual} from 'node:crypto'
import * as crypto from 'node:crypto'
import {z} from 'zod'
import {requireAccess} from './db.ts'

/** Bounded fixture computations. No network, external mutations, or production data access. */
function check(signal?:AbortSignal){requireAccess(!signal?.aborted,'cancelled',409)}
function tool<S extends z.ZodType,R>(label:string,capabilityIds:number[],schema:S,example:z.input<S>,run:(data:z.output<S>,signal?:AbortSignal)=>R){
 return {label,capabilityIds,schema,example,execute(raw:unknown,signal?:AbortSignal){check(signal);const p=schema.safeParse(raw);requireAccess(p.success,'singularity_invalid_parameters',400);const result=run(p.data,signal);check(signal);return result}}
}
const key=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/)
const instant=z.number().int().min(0).max(4102444800)
const num=z.number().finite().min(-1e9).max(1e9)
const sha=z.string().regex(/^[0-9a-f]{64}$/)
const digest=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
function unique(ids:string[],code='duplicate_id'){requireAccess(new Set(ids).size===ids.length,code,400)}

const eventSchema=z.object({
 asOf:instant,maxAgeSeconds:z.number().int().min(1).max(31536000),
 sources:z.array(z.object({id:key,enabled:z.boolean(),categories:z.array(z.enum(['market','supply','weather','regulatory','security'])).min(1).max(5)}).strict()).min(1).max(50),
 events:z.array(z.object({id:key,source:key,category:z.enum(['market','supply','weather','regulatory','security']),observedAt:instant,headline:z.string().trim().min(1).max(300),contentDigest:sha}).strict()).max(500)
}).strict()
const eventExample:z.input<typeof eventSchema>={asOf:1000,maxAgeSeconds:100,sources:[{id:'demo-feed',enabled:true,categories:['supply']}],events:[{id:'e1',source:'demo-feed',category:'supply',observedAt:990,headline:'Synthetic supply disruption',contentDigest:'a'.repeat(64)}]}
const eventIntake=tool('Event intake and freshness triage',[23],eventSchema,eventExample,(d,signal)=>{
 unique(d.sources.map(s=>s.id))
 const sources=new Map(d.sources.map(s=>[s.id,s]))
 const seen=new Map<string,string>(),accepted:{id:string;category:string;ageSeconds:number;receipt:string}[]=[],rejected:Record<string,number>={}
 let duplicates=0
 for(const e of d.events){
  check(signal)
  const k=e.source+':'+e.id,receipt=digest([e.source,e.id,e.category,e.observedAt,e.headline,e.contentDigest])
  if(seen.has(k)){requireAccess(seen.get(k)===receipt,'event_id_conflict',400);duplicates++;continue}
  seen.set(k,receipt)
  const s=sources.get(e.source),reason=!s?'unregistered_source':!s.enabled?'disabled_source':!s.categories.includes(e.category)?'category_denied':e.observedAt>d.asOf?'future_event':d.asOf-e.observedAt>d.maxAgeSeconds?'stale_event':null
  if(reason){rejected[reason]=(rejected[reason]||0)+1;continue}
  accepted.push({id:e.id,category:e.category,ageSeconds:d.asOf-e.observedAt,receipt})
 }
 accepted.sort((a,b)=>a.ageSeconds-b.ageSeconds||a.id.localeCompare(b.id))
 const counts:Record<string,number>={};for(const a of accepted)counts[a.category]=(counts[a.category]||0)+1
 return {accepted,rejected,duplicates,counts,limitations:'Supplied event batch only; source registration and content digests are caller declarations, not proof of external authenticity, truth, or live monitoring.'}
})

const federationSchema=z.object({
 purpose:key,metric:key,asOf:instant,minCohort:z.number().int().min(5).max(10000),minParticipants:z.number().int().min(2).max(20),
 grants:z.array(z.object({participant:key,purpose:key,metric:key,expiresAt:instant,revoked:z.boolean()}).strict()).max(50),
 summaries:z.array(z.object({participant:key,metric:key,count:z.number().int().min(0).max(1000000),sum:num}).strict()).max(50)
}).strict()
const federatedSummary=tool('Consent-scoped summary aggregation',[40],federationSchema,{purpose:'reporting',metric:'volume',asOf:1000,minCohort:5,minParticipants:2,grants:[{participant:'source-a',purpose:'reporting',metric:'volume',expiresAt:2000,revoked:false},{participant:'source-b',purpose:'reporting',metric:'volume',expiresAt:2000,revoked:false}],summaries:[{participant:'source-a',metric:'volume',count:10,sum:100},{participant:'source-b',metric:'volume',count:10,sum:300}]},(d,signal)=>{
 unique(d.grants.map(g=>g.participant+':'+g.purpose+':'+g.metric));unique(d.summaries.map(s=>s.participant+':'+s.metric))
 let count=0,sum=0,participants=0
 const grants=new Map(d.grants.map(g=>[g.participant+':'+g.purpose+':'+g.metric,g]))
 for(const s of d.summaries){
  check(signal)
  const g=grants.get(s.participant+':'+d.purpose+':'+s.metric)
  if(!g||g.revoked||g.expiresAt<=d.asOf||s.metric!==d.metric||s.count<d.minCohort)continue
  count+=s.count;sum+=s.sum;participants++
 }
 const release=participants>=d.minParticipants
 return {released:release,aggregate:release?{count,sum,mean:sum/count}:null,limitations:'Local aggregate over caller-attested sample summaries and grants. Not live federation, verified consent, secure multiparty computation, differential privacy, or anonymity; repeated-query differencing remains possible.'}
})

const sample=z.object({id:key,label:z.enum(['negative','positive']),vector:z.array(num).min(1).max(32)}).strict()
const transferSchema=z.object({source:z.array(sample).min(2).max(500),targetTrain:z.array(sample).min(2).max(500),targetHoldout:z.array(sample).min(2).max(500)}).strict()
const crossDomainTransfer=tool('Cross-domain classifier transfer evaluation',[42],transferSchema,{source:[{id:'s1',label:'negative',vector:[0]},{id:'s2',label:'positive',vector:[10]}],targetTrain:[{id:'t1',label:'negative',vector:[4]},{id:'t2',label:'positive',vector:[9]}],targetHoldout:[{id:'h1',label:'negative',vector:[1]},{id:'h2',label:'positive',vector:[8]}]},(d,signal)=>{
 const all=[...d.source,...d.targetTrain,...d.targetHoldout],dim=all[0].vector.length
 unique(all.map(s=>s.id));requireAccess(all.every(s=>s.vector.length===dim),'feature_dimension_mismatch',400)
 const trainingKeys=new Set([...d.source,...d.targetTrain].map(s=>JSON.stringify(s.vector)))
 requireAccess(d.targetHoldout.every(s=>!trainingKeys.has(JSON.stringify(s.vector))),'holdout_feature_overlap',400)
 const labels=['negative','positive'] as const
 function centroids(train:z.infer<typeof sample>[]){
  return labels.map(label=>{const rows=train.filter(s=>s.label===label);requireAccess(rows.length>0,'missing_class',400);return Array.from({length:dim},(_,i)=>rows.reduce((sum,s)=>sum+s.vector[i],0)/rows.length)})
 }
 const baseline=centroids(d.targetTrain),pooled=centroids([...d.source,...d.targetTrain]),source=centroids(d.source)
 const predict=(v:number[],c:number[][])=>{const distance=c.map(a=>a.reduce((n,x,i)=>n+(x-v[i])**2,0));return labels[distance[1]<distance[0]?1:0]}
 const cases=d.targetHoldout.map(s=>{check(signal);return {id:s.id,expected:s.label,baseline:predict(s.vector,baseline),sourceOnly:predict(s.vector,source),pooled:predict(s.vector,pooled)}})
 const score=(k:'baseline'|'sourceOnly'|'pooled')=>cases.filter(s=>s[k]===s.expected).length/cases.length
 return {cases,baselineAccuracy:score('baseline'),sourceAccuracy:score('sourceOnly'),pooledAccuracy:score('pooled'),accuracyDelta:score('pooled')-score('baseline'),limitations:'Nearest-centroid experiment on explicitly supplied labeled splits. No automatic model update or demonstrated transfer outside this holdout.'}
})

// Node >=24/OpenSSL support is feature-detected: real ephemeral ML-KEM-768
// encapsulation + X25519 agreement, not a new protocol or a custom cryptosystem.
const cryptoSchema=z.object({inventory:z.array(z.object({id:key,purpose:z.enum(['key_agreement','encryption','signature','hash']),primitive:z.enum(['rsa-2048','rsa-3072','x25519','ed25519','aes-256-gcm','sha256','sha384','ml-kem-768','ml-dsa-65'])}).strict()).max(100)}).strict()
type Kem={encapsulate:(k:crypto.KeyObject)=>{sharedKey:Buffer;ciphertext:Buffer};decapsulate:(k:crypto.KeyObject,ciphertext:Buffer)=>Buffer}
const quantumInventory=tool('Cryptographic migration inventory and ML-KEM self-test',[64],cryptoSchema,{inventory:[{id:'legacy-agreement',purpose:'key_agreement',primitive:'x25519'},{id:'encrypted-records',purpose:'encryption',primitive:'aes-256-gcm'}]},(d,signal)=>{
 unique(d.inventory.map(i=>i.id))
 const expected:Record<string,string[]>={'key_agreement':['rsa-2048','rsa-3072','x25519','ml-kem-768'],encryption:['aes-256-gcm'],signature:['rsa-2048','rsa-3072','ed25519','ml-dsa-65'],hash:['sha256','sha384']}
 const findings=d.inventory.map(i=>{requireAccess(expected[i.purpose].includes(i.primitive),'primitive_purpose_mismatch',400);return {...i,migrationReview:['rsa-2048','rsa-3072','x25519','ed25519'].includes(i.primitive),family:i.primitive.startsWith('ml-')?'post-quantum':i.purpose==='encryption'||i.purpose==='hash'?'symmetric_or_hash':'classical_public_key'}})
 const kem=crypto as unknown as Partial<Kem>
 if(typeof kem.encapsulate!=='function'||typeof kem.decapsulate!=='function')return {findings,selfTest:{available:false,agreement:false,tamperRejected:false,status:'unsupported_runtime' as const},limitations:'Runtime lacks ML-KEM operations; no migration or compliance claim.'}
 let available=false,agreement=false,tamperRejected=false,stage:'unsupported_runtime'|'execution_failed'|'executed'='unsupported_runtime'
 const sensitive:Buffer[]=[]
 try{
  check(signal)
  const kp=(generateKeyPairSync as unknown as (type:string)=>{publicKey:crypto.KeyObject;privateKey:crypto.KeyObject})('ml-kem-768')
  stage='execution_failed'
  const a=generateKeyPairSync('x25519'),b=generateKeyPairSync('x25519')
  const encapsulated=kem.encapsulate(kp.publicKey),decapsulated=kem.decapsulate(kp.privateKey,encapsulated.ciphertext)
  sensitive.push(encapsulated.sharedKey,decapsulated)
  const ab=diffieHellman({privateKey:a.privateKey,publicKey:b.publicKey}),ba=diffieHellman({privateKey:b.privateKey,publicKey:a.publicKey});sensitive.push(ab,ba)
  const combinedA=Buffer.concat([ab,encapsulated.sharedKey]),combinedB=Buffer.concat([ba,decapsulated]);sensitive.push(combinedA,combinedB)
  const salt=Buffer.alloc(32),info=Buffer.from('nexus-fixture-self-test-v1')
  const derivedA=Buffer.from(hkdfSync('sha256',combinedA,salt,info,32)),derivedB=Buffer.from(hkdfSync('sha256',combinedB,salt,info,32));sensitive.push(derivedA,derivedB)
  available=true;agreement=timingSafeEqual(derivedA,derivedB)
  const changed=Buffer.from(encapsulated.ciphertext);changed[0]^=1
  const different=kem.decapsulate(kp.privateKey,changed);sensitive.push(different);tamperRejected=!timingSafeEqual(encapsulated.sharedKey,different);stage='executed'
 }catch(e){if(signal?.aborted)throw e;available=false;agreement=false;tamperRejected=false}finally{for(const b of sensitive)b.fill(0)}
 return {findings,selfTest:{available,agreement,tamperRejected,status:stage},limitations:'Ephemeral local primitive interoperability test only. TamperRejected means a changed ciphertext derives a different secret, not authenticated message rejection. Not production hybrid protocol, authenticated key exchange, key inventory attestation, or quantum-safe migration.'}
})

const syntheticId=z.string().regex(/^SYN-[A-Z0-9]{1,32}$/)
const fhirSchema=z.object({
 synthetic:z.literal(true),patients:z.array(z.object({resourceType:z.literal('Patient'),id:syntheticId,active:z.boolean()}).strict()).min(1).max(100),
 appointments:z.array(z.object({resourceType:z.literal('Appointment'),id:syntheticId,status:z.enum(['proposed','pending','booked','cancelled']),start:instant,end:instant,participant:z.array(z.object({actor:z.object({reference:z.string().regex(/^Patient\/SYN-[A-Z0-9]{1,32}$/)}).strict(),status:z.enum(['accepted','declined','tentative','needs-action'])}).strict()).min(1).max(10)}).strict()).max(100),
 hl7:z.array(z.string().min(1).max(500)).max(100)
}).strict()
const clinicalFixture=tool('Synthetic healthcare scheduling interoperability checks',[169],fhirSchema,{synthetic:true,patients:[{resourceType:'Patient',id:'SYN-P1',active:true}],appointments:[{resourceType:'Appointment',id:'SYN-A1',status:'booked',start:100,end:200,participant:[{actor:{reference:'Patient/SYN-P1'},status:'accepted'}]}],hl7:['MSH|^~\\&|||||||SIU^S12|SYN-M1|P|2.5\rSCH|SYN-A1\rPID|||SYN-P1']},(d,signal)=>{
 unique(d.patients.map(p=>p.id));unique(d.appointments.map(a=>a.id))
 const patients=new Map(d.patients.map(p=>[p.id,p])),appointments=new Map(d.appointments.map(a=>[a.id,a])),messages=new Set<string>()
 for(const a of d.appointments){check(signal);requireAccess(a.start<a.end,'invalid_appointment_range',400);unique(a.participant.map(p=>p.actor.reference));requireAccess(a.participant.every(p=>patients.get(p.actor.reference.slice(8))?.active),'unknown_or_inactive_patient',400)}
 for(const raw of d.hl7){
  check(signal)
  const lines=raw.split(/\r\n|\r|\n/);requireAccess(lines.length===3,'unsupported_hl7_segments',400)
  const [m,s,p]=lines.map(x=>x.split('|'))
  requireAccess(m.length===12&&m[0]==='MSH'&&m[1]==='^~\\&'&&m.slice(2,8).every(x=>x==='')&&m[8]==='SIU^S12'&&syntheticId.safeParse(m[9]).success&&m[10]==='P'&&m[11]==='2.5','invalid_hl7_header',400)
  requireAccess(s.length===2&&s[0]==='SCH'&&syntheticId.safeParse(s[1]).success&&p.length===4&&p[0]==='PID'&&p[1]===''&&p[2]===''&&syntheticId.safeParse(p[3]).success,'invalid_hl7_synthetic_fields',400)
  requireAccess(!messages.has(m[9]),'duplicate_hl7_message',400);messages.add(m[9])
  requireAccess(appointments.get(s[1])?.participant.some(v=>v.actor.reference==='Patient/'+p[3]),'hl7_fhir_reference_mismatch',400)
 }
 return {patientCount:d.patients.length,appointmentCount:d.appointments.length,matchedMessages:messages.size,limitations:'Synthetic restricted FHIR-shaped and HL7 v2 scheduling fixture correspondence only; not complete FHIR/HL7 conformance, live electronic health record, clinical decision support, or real appointment execution.'}
})

export const researchGapTools={eventIntake,federatedSummary,crossDomainTransfer,quantumInventory,clinicalFixture}
