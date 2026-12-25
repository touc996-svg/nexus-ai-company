import {performance} from 'node:perf_hooks'
import {semantics,SemanticEndpoint,type Intent} from '../lib/voice-semantics.ts'
// Small, intentionally transparent text/energy fixtures for engineering checks.
// No voice recordings, accent inference, calibrated probabilities or production claims.
const intents:[string,Intent][]=[
 ['What time is the meeting','question'],['How should I calculate the margin','calculation'],
 ['Create a lead for this company','action'],['Explain this process','explanation'],
 ['Actually I mean the other one','correction'],['Comment expliquer ce résultat','question'],
 ['Calcular el crecimiento de ingresos','calculation'],['Annuler le rendez-vous','action'],
 ['Mwen vle konnen kijan bagay sa mache','question'],['Eksplike pwosesis la','explanation'],
 ['I mean do not cancel the reservation','correction'],['Please send the file but','action']
]
const observations=intents.map(([text,expected])=>({expected,top:semantics(text).hypotheses[0].intent,within:semantics(text).hypotheses.some(h=>h.intent===expected)}))
const endings:[string,number,boolean][]=[
 ['I want to explain because',1800,false],['Je veux expliquer parce que',1800,false],['Quiero explicar pero',1800,false],['Mwen vle pale paske',1800,false],
 ['Please explain the result',1800,true],['That is all',1000,true]
]
const frame=(e:SemanticEndpoint,rms:number,ms:number)=>{for(let i=0;i<ms;i+=50)e.frame(rms,50)}
const decisions=endings.map(([text,ms,expected])=>{const e=new SemanticEndpoint();frame(e,.003,300);frame(e,.06,600);e.transcript(text);frame(e,.003,ms);return {expected,actual:e.endpoint()}})
const durations=[]
for(let i=0;i<1000;i++){const start=performance.now();semantics(intents[i%intents.length][0]);durations.push(performance.now()-start)}
durations.sort((a,b)=>a-b)
console.log(JSON.stringify({fixtureOnly:true,intent:{samples:observations.length,topOneCorrect:observations.filter(x=>x.expected===x.top).length,withinHypotheses:observations.filter(x=>x.within).length,observations},endpoint:{samples:decisions.length,correct:decisions.filter(x=>x.actual===x.expected).length,premature:decisions.filter(x=>x.actual&&!x.expected).length,incompleteSamples:decisions.filter(x=>!x.expected).length},semanticOnlyLatencyMs:{samples:durations.length,p50:durations[500],p95:durations[950]},unmeasured:['real audio endpoint accuracy','accent WER/CER','time to first audible response','interruption rates','real session stability']},null,2))
