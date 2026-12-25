import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {z} from 'zod'
const manifest=z.array(z.object({id:z.string().max(80),group:z.string().max(80),reference:z.string().max(2000),hypothesis:z.string().max(2000),latencyMs:z.number().nonnegative().optional()}).strict()).min(1).max(500)
function normalize(value:string){return value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu,' ').replace(/\s+/g,' ').trim()}
export function editDistance<T>(a:T[],b:T[]){let row=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){const next=[i];for(let j=1;j<=b.length;j++)next[j]=Math.min(row[j]+1,next[j-1]+1,row[j-1]+(a[i-1]===b[j-1]?0:1));row=next}return row[b.length]}
export function scoreManifest(raw:unknown){
 const rows=manifest.parse(raw);const groups=new Map<string,{samples:number;wordErrors:number;words:number;charErrors:number;chars:number;latencyMs:number[]}>()
 for(const r of rows){const a=normalize(r.reference),b=normalize(r.hypothesis),aw=a.split(' ').filter(Boolean),bw=b.split(' ').filter(Boolean);if(!aw.length)throw Error('Reference must contain a word')
  const group=groups.get(r.group)||{samples:0,wordErrors:0,words:0,charErrors:0,chars:0,latencyMs:[]}
  group.samples++;group.wordErrors+=editDistance(aw,bw);group.words+=aw.length;group.charErrors+=editDistance([...a],[...b]);group.chars+=[...a].length;if(r.latencyMs!==undefined)group.latencyMs.push(r.latencyMs);groups.set(r.group,group)
 }
 return [...groups.entries()].map(([group,x])=>({group,samples:x.samples,wer:x.wordErrors/x.words,cer:x.charErrors/x.chars,meanLatencyMs:x.latencyMs.length?x.latencyMs.reduce((a,b)=>a+b,0)/x.latencyMs.length:null,measuredLatencySamples:x.latencyMs.length}))
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){if(!process.argv[2])throw Error('Pass a private consented transcript manifest (JSON)');console.log(JSON.stringify(scoreManifest(JSON.parse(readFileSync(process.argv[2],'utf8'))),null,2))}
