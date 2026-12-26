import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {z} from 'zod'
import {requireAccess} from './db.ts'

const sha=(text:string|Buffer)=>createHash('sha256').update(text).digest('hex')
const check=(signal?:AbortSignal)=>requireAccess(!signal?.aborted,'cancelled',409)
function tool<S extends z.ZodType,R>(label:string,capabilityIds:number[],schema:S,example:z.input<S>,run:(value:z.output<S>,signal?:AbortSignal)=>R){
 return {label,capabilityIds,schema,example,execute(raw:unknown,signal?:AbortSignal){check(signal);const data=schema.safeParse(raw);requireAccess(data.success,'singularity_invalid_parameters',400);const result=run(data.data,signal);check(signal);return result}}
}

// No caller-supplied code, executable, flags, environment, host or pathname.
// Both fixtures execute fixed source in bounded child processes, not a general sandbox.
function fixture(source:string,input:unknown,signal?:AbortSignal):unknown{
 check(signal)
 const result=spawnSync(process.execPath,['--max-old-space-size=48','--input-type=commonjs','-e',source],{
  input:JSON.stringify(input),encoding:'utf8',timeout:3000,maxBuffer:32768,env:{},windowsHide:true,shell:false,killSignal:'SIGKILL'
 })
 check(signal)
 requireAccess(!result.error&&result.status===0,'execution_fixture_failed_or_timeout',503)
 try{return JSON.parse(result.stdout)}catch{throw Error('execution_fixture_invalid_output')}
}

const hpcSchema=z.object({iterations:z.number().int().min(1000).max(2000000),workers:z.number().int().min(2).max(4),seed:z.number().int().min(0).max(0xffffffff)}).strict()
const hpcSource=String.raw`
const {Worker}=require('node:worker_threads'),fs=require('node:fs');
function chunk(start,end,seed){let value=0; for(let i=start;i<end;i++){let x=(i^seed)>>>0;for(let k=0;k<24;k++){x=Math.imul(x^(x>>>16),0x45d9f3b)>>>0;}value=(value+x)>>>0;}return value;}
(async()=>{
const {iterations,workers,seed}=JSON.parse(fs.readFileSync(0,'utf8'));
let t=performance.now(),serial=chunk(0,iterations,seed),serialMs=performance.now()-t;
t=performance.now();
const values=await Promise.all(Array.from({length:workers},(_,i)=>new Promise((resolve,reject)=>{
 const start=Math.floor(iterations*i/workers),end=Math.floor(iterations*(i+1)/workers),worker=new Worker(
 'const {parentPort,workerData}=require("node:worker_threads");const chunk='+chunk.toString()+';parentPort.postMessage(chunk(...workerData));',
 {eval:true,workerData:[start,end,seed],resourceLimits:{maxOldGenerationSizeMb:16,maxYoungGenerationSizeMb:4,stackSizeMb:1}});
 worker.once('message',resolve);worker.once('error',reject);worker.once('exit',code=>{if(code!==0)reject(Error('worker_exit'));});
})));
const parallelMs=performance.now()-t,parallel=values.reduce((a,b)=>(a+b)>>>0,0);
console.log(JSON.stringify({serial,parallel,serialMs,parallelMs,workers,iterations,partitionChecksums:values}));
})().catch(()=>{process.exitCode=1;});
`
const hpcResult=z.object({serial:z.number().int().min(0).max(0xffffffff),parallel:z.number().int().min(0).max(0xffffffff),serialMs:z.number().nonnegative(),parallelMs:z.number().nonnegative(),workers:z.number().int(),iterations:z.number().int(),partitionChecksums:z.array(z.number().int().min(0).max(0xffffffff)).min(2).max(4)}).strict()
const hpc=tool('Bounded parallel CPU checksum benchmark',[154],hpcSchema,{iterations:20000,workers:2,seed:7},(x,signal)=>{
 const r=hpcResult.parse(fixture(hpcSource,x,signal))
 requireAccess(r.serial===r.parallel&&r.iterations===x.iterations&&r.workers===x.workers&&r.partitionChecksums.length===x.workers&&r.partitionChecksums.reduce((a,b)=>(a+b)>>>0,0)===r.serial,'parallel_checksum_mismatch',500)
 return {...r,checksumsMatch:true,speedup:r.parallelMs>0?r.serialMs/r.parallelMs:null,limitations:'Fixed CPU integer checksum, actual worker threads with bounded workload/worker heap and 3s child deadline. Timings measured on this host, include worker startup; no guaranteed speedup, GPU, arbitrary computation or sandbox. Cancellation checked before and after bounded synchronous execution.'}
})

// Pre-reviewed module: (i32,i32)->i32 exported as op. Exactly two local.get and one arithmetic op.
// No memory, tables, globals, imports, calls, branches, loops or arbitrary module input.
function wasmBytes(opcode:number){return Buffer.from([0,97,115,109,1,0,0,0,1,7,1,96,2,127,127,1,127,3,2,1,0,7,6,1,2,111,112,0,0,10,9,1,7,0,32,0,32,1,opcode,11])}
const wasmSchema=z.object({operation:z.enum(['i32_add','i32_multiply']),left:z.number().int().min(-2147483648).max(2147483647),right:z.number().int().min(-2147483648).max(2147483647)}).strict()
const wasm=tool('Approved fixed WebAssembly arithmetic execution',[156],wasmSchema,{operation:'i32_multiply',left:12,right:-9},x=>{
 const bytes=wasmBytes(x.operation==='i32_add'?106:108)
 requireAccess(WebAssembly.validate(bytes),'approved_wasm_invalid',500)
 const module=new WebAssembly.Module(bytes)
 requireAccess(WebAssembly.Module.imports(module).length===0,'approved_wasm_imports',500)
 const exports=WebAssembly.Module.exports(module)
 requireAccess(exports.length===1&&exports[0].name==='op'&&exports[0].kind==='function','approved_wasm_exports',500)
 const instance=new WebAssembly.Instance(module,{})
 const op=instance.exports.op as (left:number,right:number)=>number
 const result=op(x.left,x.right),reference=x.operation==='i32_add'?(x.left+x.right)|0:Math.imul(x.left,x.right)
 requireAccess(result===reference,'approved_wasm_mismatch',500)
 return {operation:x.operation,operandType:'signed i32',wraparound:true,result,verified:true,moduleSha256:sha(bytes),imports:0,limitations:'Only the built-in module with one arithmetic instruction is accepted. No caller bytecode, memory, imports, IO, loops, filesystem or network. No general untrusted WASM runtime or fuel metering claim.'}
})

// Pure in-memory text edit review. Paths are identifiers, never accessed on the host.
const path=z.string().min(1).max(120).refine(p=>/^(?:src|tests|docs)\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/.test(p)&&p.split('/').every(s=>s!=='.'&&s!=='..'&&!s.startsWith('.')&&!['node_modules','secrets'].includes(s)))
const text=z.string().max(12000).refine(s=>!s.includes('\u0000'))
const digest=z.string().regex(/^[a-f0-9]{64}$/)
const edits=z.discriminatedUnion('operation',[
 z.object({operation:z.literal('replace'),path,expectedSha256:digest,before:text.min(1),after:text}).strict(),
 z.object({operation:z.literal('add'),path,content:text}).strict()
])
const patchSchema=z.object({files:z.array(z.object({path,content:text}).strict()).max(16),edits:z.array(edits).min(1).max(10)}).strict()
const patch=tool('Scoped source patch review and in-memory application',[37],patchSchema,{files:[{path:'src/demo.ts',content:'export const level = 1;\n'}],edits:[{operation:'replace',path:'src/demo.ts',expectedSha256:sha('export const level = 1;\n'),before:'level = 1',after:'level = 2'}]},(x,signal)=>{
 const files=new Map(x.files.map(f=>[f.path,f.content] as const))
 requireAccess(files.size===x.files.length,'duplicate_patch_path',400)
 requireAccess(new Set(x.edits.map(e=>e.path)).size===x.edits.length,'duplicate_patch_edit',400)
 const changes=[]
 for(const edit of x.edits){
  check(signal);const previous=files.get(edit.path)
  let output:string
  if(edit.operation==='add'){requireAccess(previous===undefined,'patch_path_exists',409);output=edit.content}
  else{
   requireAccess(previous!==undefined&&sha(previous)===edit.expectedSha256,'patch_stale_or_missing_source',409)
   const start=previous.indexOf(edit.before)
   requireAccess(start>=0&&previous.indexOf(edit.before,start+1)<0,'patch_context_not_unique',409)
   output=previous.slice(0,start)+edit.after+previous.slice(start+edit.before.length)
  }
  requireAccess(Buffer.byteLength(output)<=12000,'patch_file_limit',413)
  files.set(edit.path,output)
  changes.push({path:edit.path,beforeSha256:previous===undefined?null:sha(previous),afterSha256:sha(output),content:output,changed:previous!==output})
 }
 requireAccess(Buffer.byteLength(JSON.stringify(changes))<=50000,'patch_output_limit',413)
 return {changes,reviewRequired:true,repositoryWritten:false,testsExecuted:false,limitations:'Atomic review of caller-supplied text snapshots only; validates unique context, path identifiers and compare-and-swap digests. Does not execute code or write a repository, run tests, create branches, commit, push or apply an external patch.'}
})

// Creates its own ephemeral listeners bound to 127.0.0.1 only. Never accepts a URL or host.
// Actual HTTP round-trip measurements include server delay and local client overhead.
const trafficSchema=z.object({probes:z.number().int().min(2).max(6),timeoutMs:z.number().int().min(50).max(500),endpoints:z.tuple([z.object({delayMs:z.number().int().min(0).max(100),status:z.union([z.literal(200),z.literal(503)])}).strict(),z.object({delayMs:z.number().int().min(0).max(100),status:z.union([z.literal(200),z.literal(503)])}).strict()])}).strict()
const trafficSource=String.raw`
const {createServer,get}=require('node:http'),fs=require('node:fs');
const config=JSON.parse(fs.readFileSync(0,'utf8')),servers=[];
async function listen(fixture){
 const server=createServer((req,res)=>{setTimeout(()=>{if(!res.destroyed){res.writeHead(fixture.status,{'content-type':'text/plain'});res.end('fixture');}},fixture.delayMs);});
 servers.push(server);await new Promise((r,j)=>{server.once('error',j);server.listen(0,'127.0.0.1',r);});return server.address().port;
}
function probe(port){
 return new Promise(resolve=>{const start=performance.now();let finished=false;
 const done=(status,error)=>{if(finished)return;finished=true;resolve({status,error,durationMs:performance.now()-start});};
 const req=get({hostname:'127.0.0.1',port,path:'/',agent:false},res=>{res.on('end',()=>done(res.statusCode,null));res.on('error',()=>done(null,'network'));res.resume();});
 req.setTimeout(config.timeoutMs,()=>{done(null,'timeout');req.destroy();});
 req.on('error',()=>done(null,'network'));
 });
}
(async()=>{
try{const ports=await Promise.all(config.endpoints.map(listen));const rows=ports.map(()=>[]);
for(let i=0;i<config.probes;i++)await Promise.all(ports.map(async(port,j)=>rows[j].push(await probe(port))));
console.log(JSON.stringify(rows));}
finally{servers.forEach(s=>s.close());}
})().catch(()=>{process.exitCode=1;});
`
const probeResult=z.object({status:z.number().int().nullable(),error:z.enum(['timeout','network']).nullable(),durationMs:z.number().nonnegative()}).strict()
const traffic=tool('Measured two-endpoint loopback traffic comparison',[107],trafficSchema,{probes:2,timeoutMs:500,endpoints:[{delayMs:5,status:200},{delayMs:12,status:503}]},(x,signal)=>{
 const rows=z.tuple([z.array(probeResult).min(2).max(6),z.array(probeResult).min(2).max(6)]).parse(fixture(trafficSource,x,signal))
 const endpoints=rows.map((probes,i)=>{
  requireAccess(probes.length===x.probes,'traffic_probe_count',500)
  const success=probes.filter(p=>p.status===200&&!p.error),meanMs=success.length?success.reduce((n,p)=>n+p.durationMs,0)/success.length:null
  return {fixture:i+1,success:success.length,errors:probes.length-success.length,timeouts:probes.filter(p=>p.error==='timeout').length,meanSuccessfulMs:meanMs,probes}
 })
 const ranked=endpoints.filter(p=>p.success>0).sort((a,b)=>b.success-a.success||(a.meanSuccessfulMs??Infinity)-(b.meanSuccessfulMs??Infinity)||a.fixture-b.fixture)
 return {endpoints,recommendedFixture:ranked[0]?.fixture??null,changedRouting:false,limitations:'Two isolated localhost HTTP servers created by this tool with caller-declared fixture response delays/status only. Real measured HTTP round-trip timing and error counts; no arbitrary URL, external network, actual global traffic, routing change or production SLA claim.'}
})

export const executionGapTools={parallel_cpu_checksum:hpc,approved_wasm_arithmetic:wasm,source_patch_review:patch,loopback_traffic_measurement:traffic}
