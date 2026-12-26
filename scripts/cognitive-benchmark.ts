import {readFileSync} from 'node:fs'
import {chooseCognitive,executeCognitive} from '../backend/cognitive.ts'
type Case={suite:string;domain:string;prompt:string;expected:string}
export const cases:Case[]=JSON.parse(readFileSync(new URL('../tests/fixtures/cognitive-v010.json',import.meta.url),'utf8'))
// Numeric tolerance and whitespace normalization equivalent to V0.10 benchmark.score.
export function matches(actual:string,expected:string){
 const a=Number(actual),b=Number(expected)
 return actual.trim()!==''&&expected.trim()!==''&&Number.isFinite(a)&&Number.isFinite(b)?Math.abs(a-b)<=Math.max(1e-9,1e-9*Math.max(Math.abs(a),Math.abs(b))):actual.toLowerCase().replace(/\s+/g,'')===expected.toLowerCase().replace(/\s+/g,'')
}
export function benchmark(){
 const results=[]
 for(const suite of new Set(cases.map(c=>c.suite))){
  const rows=cases.filter(c=>c.suite===suite),times:number[]=[],failures:string[]=[];let errors=0
  for(const c of rows){
   const start=performance.now()
   try{const selection=chooseCognitive(c.prompt),answer=selection?executeCognitive(selection).answer:'unsupported';if(!matches(answer,c.expected))failures.push(c.prompt+' => '+answer+' expected '+c.expected)}
   catch(e){errors++;failures.push(c.prompt+' => '+String(e))}
   finally{times.push(performance.now()-start)}
  }
  times.sort((a,b)=>a-b)
  results.push({suite,total:rows.length,passed:rows.length-failures.length,errors,medianMs:(times[Math.floor((times.length-1)/2)]+times[Math.floor(times.length/2)])/2,p95Ms:times[Math.ceil(times.length*.95)-1],failures})
 }
 return results
}
if(process.argv[1]&&new URL('file://'+process.argv[1]).href===import.meta.url){
 const results=benchmark();console.log(JSON.stringify(results,null,2));if(results.some(r=>r.failures.length))process.exitCode=1
}
