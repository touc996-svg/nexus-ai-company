import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {executionGapTools as tools} from '../backend/singularity-execution-gaps.ts'

const sha=(s:string)=>createHash('sha256').update(s).digest('hex')

test('bounded CPU workers partition and reduce real computation consistently with an independent fixed checksum',()=>{
 const run=tools.parallel_cpu_checksum.execute({iterations:20000,workers:2,seed:7})
 assert.equal(run.serial,1422619211)
 assert.equal(run.parallel,run.serial)
 assert.equal(run.workers,2)
 assert.deepEqual(run.partitionChecksums,[491524877,931094334])
 assert.equal(run.checksumsMatch,true)
 assert.ok(run.serialMs>=0&&run.parallelMs>=0)
 assert.throws(()=>tools.parallel_cpu_checksum.execute({iterations:2000001,workers:2,seed:7}))
 assert.throws(()=>tools.parallel_cpu_checksum.execute({iterations:20000,workers:5,seed:7}))
})

test('approved WASM arithmetic executes signed i32 and verifies against a separate native reference',()=>{
 const multiply=tools.approved_wasm_arithmetic.execute({operation:'i32_multiply',left:12,right:-9})
 assert.equal(multiply.result,-108)
 assert.equal(multiply.imports,0)
 assert.equal(multiply.verified,true)
 assert.match(multiply.moduleSha256,/^[a-f0-9]{64}$/)
 const wrap=tools.approved_wasm_arithmetic.execute({operation:'i32_add',left:2147483647,right:1})
 assert.equal(wrap.result,-2147483648)
 assert.notEqual(wrap.moduleSha256,multiply.moduleSha256)
 assert.throws(()=>tools.approved_wasm_arithmetic.execute({operation:'i32_add',left:2147483648,right:1}))
 assert.throws(()=>tools.approved_wasm_arithmetic.execute({operation:'i32_multiply',left:1,right:2,module:'arbitrary'}))
})

test('source review validates baseline hashes, context and paths without touching a host file',()=>{
 const original='export const level = 1;\n'
 const snapshot={files:[{path:'src/demo.ts',content:original}],edits:[{operation:'replace',path:'src/demo.ts',before:'level = 1',after:'level = 2',expectedSha256:sha(original)}]}
 const run=tools.source_patch_review.execute(snapshot)
 assert.deepEqual(run.changes,[{path:'src/demo.ts',beforeSha256:sha(original),afterSha256:sha('export const level = 2;\n'),content:'export const level = 2;\n',changed:true}])
 assert.equal(snapshot.files[0].content,original)
 assert.equal(run.reviewRequired,true)
 assert.equal(run.repositoryWritten,false)
 assert.equal(run.testsExecuted,false)
 assert.throws(()=>tools.source_patch_review.execute({...snapshot,edits:[{...snapshot.edits[0],expectedSha256:'0'.repeat(64)}]}))
 const duplicate='a a'
 assert.throws(()=>tools.source_patch_review.execute({files:[{path:'src/demo.ts',content:duplicate}],edits:[{operation:'replace',path:'src/demo.ts',before:'a',after:'b',expectedSha256:sha(duplicate)}]}))
 assert.throws(()=>tools.source_patch_review.execute({files:[],edits:[{operation:'add',path:'src/../.env',content:'bad'}]}))
 assert.throws(()=>tools.source_patch_review.execute({files:snapshot.files,edits:[{operation:'add',path:'src/demo.ts',content:'already exists'}]}))
 assert.throws(()=>tools.source_patch_review.execute({files:snapshot.files,edits:[...snapshot.edits,...snapshot.edits]}))
})

test('loopback probes measure actual HTTP status and latency and reject arbitrary destinations',()=>{
 const run=tools.loopback_traffic_measurement.execute({probes:2,timeoutMs:500,endpoints:[{delayMs:0,status:200},{delayMs:1,status:503}]})
 assert.equal(run.recommendedFixture,1)
 assert.equal(run.changedRouting,false)
 assert.equal(run.endpoints[0].success,2)
 assert.equal(run.endpoints[1].errors,2)
 assert.ok(run.endpoints[0].probes.every(p=>p.status===200&&p.durationMs>=0))
 assert.ok(run.endpoints[1].probes.every(p=>p.status===503&&p.durationMs>=0))
 assert.throws(()=>tools.loopback_traffic_measurement.execute({probes:2,timeoutMs:100,endpoints:[{delayMs:5,status:200,host:'169.254.169.254'},{delayMs:1,status:200}]}))
 const timed=tools.loopback_traffic_measurement.execute({probes:2,timeoutMs:50,endpoints:[{delayMs:100,status:200},{delayMs:100,status:200}]})
 assert.equal(timed.recommendedFixture,null)
 assert.ok(timed.endpoints.every(e=>e.timeouts===2&&e.success===0))
})

test('all execution-gap tools honor cancellation before execution and reject extra fields',()=>{
 const abort=new AbortController()
 abort.abort()
 for(const tool of Object.values(tools)){
  assert.throws(()=>tool.execute(tool.example,abort.signal))
  assert.throws(()=>tool.execute({...tool.example,unexpected:'reject'}))
 }
})
