import {spawn} from 'node:child_process'
import {existsSync} from 'node:fs'
import {z} from 'zod'
import {requireAccess,Problem} from './db.ts'

export const datasetInput=z.object({operation:z.enum(['summary','linearForecast','scenario']),values:z.array(z.number().finite().min(-1e12).max(1e12)).min(2).max(500),horizon:z.number().int().min(1).max(24).default(3)}).strict()
const program=`
import json,sys,statistics,math
p=json.load(sys.stdin); x=p["values"]; n=len(x)
if p["operation"]=="summary":
 r={"count":n,"mean":statistics.mean(x),"median":statistics.median(x),"populationVariance":statistics.pvariance(x),"min":min(x),"max":max(x)}
elif p["operation"]=="linearForecast":
 m=statistics.mean(x); t=(n-1)/2
 slope=sum((i-t)*(v-m) for i,v in enumerate(x))/sum((i-t)**2 for i in range(n))
 r={"slope":slope,"forecast":[m+slope*(n+i-t) for i in range(p["horizon"])]}
else:
 r={"baseline":sum(x),"lower":sum(x)*0.9,"upper":sum(x)*1.1}
print(json.dumps(r,allow_nan=False))
`
let running=0
export function sandboxConfigured(env=process.env){
 return env.NEXUS_PYTHON_SANDBOX==='1'&&process.platform==='linux'&&['/usr/bin/bwrap','/usr/bin/prlimit','/usr/bin/python3'].every(existsSync)
}
/** Fixed analytical programs only; no user source, imports, shell, files or URLs.
 * Linux namespaces, no host mounts except OS interpreter/libs, private tmpfs, rlimits.
 * No fallback to unsandboxed execution, including on macOS. */
export async function runDataset(raw:unknown,signal:AbortSignal,env=process.env){
 const p=datasetInput.safeParse(raw);requireAccess(p.success,'invalid_dataset',400)
 requireAccess(sandboxConfigured(env),'python_sandbox_unavailable',503)
 requireAccess(!signal.aborted&&running<2,'python_busy_or_cancelled',429)
 const started=Date.now();running++
 try{
  const args=['--unshare-all','--die-with-parent','--new-session','--cap-drop','ALL','--clearenv','--ro-bind','/usr','/usr']
  for(const dir of ['/lib','/lib64'])if(existsSync(dir))args.push('--ro-bind',dir,dir)
  args.push('--proc','/proc','--dev','/dev','--size','16777216','--tmpfs','/tmp','--chdir','/tmp','--setenv','PATH','/usr/bin','--setenv','HOME','/tmp','--','/usr/bin/python3','-I','-B','-c',program)
  const output=await new Promise<string>((resolve,reject)=>{
   const child=spawn('/usr/bin/prlimit',['--as=536870912','--cpu=3','--fsize=1048576','--nofile=32','--core=0','--','/usr/bin/bwrap',...args],{env:{},cwd:'/',stdio:['pipe','pipe','ignore'],shell:false})
   let bytes=0,failed=false,reason='python_sandbox_failed';const chunks:Buffer[]=[]
   const kill=(why:string)=>{failed=true;reason=why;child.kill('SIGKILL')}
   const abort=()=>kill('python_cancelled')
   const timer=setTimeout(()=>kill('python_timeout'),5000)
   signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort()
   child.stdout.on('data',(b:Buffer)=>{bytes+=b.length;if(bytes>32768)kill('python_output_limit');else chunks.push(b)})
   child.stdin.on('error',()=>{})
   child.once('error',()=>{failed=true})
   child.once('close',code=>{clearTimeout(timer);signal.removeEventListener('abort',abort);if(failed||code!==0)reject(new Problem(503,reason));else resolve(Buffer.concat(chunks).toString('utf8'))})
   child.stdin.end(JSON.stringify(p.data))
  })
  const result=JSON.parse(output)
  requireAccess(result&&typeof result==='object'&&!Array.isArray(result),'python_invalid_output',502)
  return {result,status:'executed',verification:'unverified',durationMs:Date.now()-started,assumptions:'User-supplied dataset; scenario is illustrative +/-10%, forecast is linear extrapolation.'}
 }finally{running--}
}
