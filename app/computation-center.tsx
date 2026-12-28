import React,{useEffect,useRef,useState} from 'react'
import type {Access} from './access'
import {productionRequest} from './production-center'
const examples={
 cognitive:"Calculate sum(sorted([42,7,-42]))",
 calculate:{operation:'revenue',values:['45000','57000','68000']},
 python:{operation:'summary',values:[45000,57000,68000],horizon:3},
 verify:{assumptions:['Revenue values are hypothetical'],claims:[{key:'growth',value:'26.6667',evidence:'calculation',calculation:{operation:'growth',a:'45000',b:'57000'},field:'result'}],required:['growth']}
}
export function ComputationCenter({access}:{access:Access}){
 const [op,setOp]=useState<keyof typeof examples>('calculate'),[input,setInput]=useState(JSON.stringify(examples.calculate,null,2)),[result,setResult]=useState<any>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false)
 const current=useRef<AbortController|null>(null)
 useEffect(()=>()=>current.current?.abort(),[])
 async function run(kind:string){
  current.current?.abort();const controller=new AbortController();current.current=controller;setBusy(true);setError('');setResult(null)
  try{const body=kind==='health'?{op:kind}:{op:kind,input:kind==='cognitive'?input:JSON.parse(input)};const r=await productionRequest(access,'/api/compute',body,controller.signal);if(!controller.signal.aborted)setResult(r)}
  catch(e){if(!controller.signal.aborted)setError((e as Error).message==='reauth'?'Administrative verification expired. Verify your session before running Python again.':(e as Error).message)}
  finally{if(current.current===controller)setBusy(false)}
 }
 return <section className="ncc-panel"><h2>Computation &amp; verification</h2><p>Exact decimal calculations, structured consistency checks and isolated analytical datasets. Results are conditional on supplied inputs, not independently sourced business facts.</p>
 <form className="ncc-learning-form" onSubmit={e=>{e.preventDefault();void run(op)}}><label>Tool<select disabled={busy} value={op} onChange={e=>{const k=e.target.value as keyof typeof examples;setOp(k);setInput(k==='cognitive'?examples.cognitive:JSON.stringify(examples[k],null,2));setResult(null)}}><option value="cognitive">Cognitive computation</option><option value="calculate">Precision calculator</option><option value="python">Isolated Python dataset</option><option value="verify">Structured reasoning verification</option></select></label><label>{op==='cognitive'?'Calculation request (no model fallback)':'Input (JSON)'}<textarea rows={8} maxLength={50000} value={input} onChange={e=>setInput(e.target.value)}/></label><button disabled={busy}>Execute</button><button type="button" disabled={busy} onClick={()=>void run('health')}>Service diagnostics</button>{busy&&<button type="button" onClick={()=>{current.current?.abort();setBusy(false);setError('Cancelled locally.')}}>Cancel</button>}</form>
 {error&&<p role="alert">{error}</p>}{busy&&<p role="status">Executing…</p>}{result&&<div aria-live="polite"><h3>Execution result</h3><pre className="omega-json">{JSON.stringify(result,null,2)}</pre></div>}
 </section>
}
