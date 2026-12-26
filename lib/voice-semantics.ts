/** Bounded, revision-based hypotheses, not a language model or confirmed intent. */
export type Intent='question'|'calculation'|'action'|'explanation'|'correction'|'unknown'
const patterns:Record<Exclude<Intent,'unknown'>,RegExp>={
 question:/\b(what|why|how|when|where|who|which|quel|pourquoi|comment|quand|dónde|cuándo|cómo|qué|kijan|kisa|kilè|poukisa)\b|[?¿]/iu,
 calculation:/\b(calculate|calcul|calculer|calcula|growth|revenue|forecast|profit|margin|roi|croissance|revenu|crecimiento|ingresos|kalkile|pousantaj|revni)\b|\d+\s*[%+*/]/iu,
 action:/\b(create|cancel|reschedule|assign|send|delete|book|créer|annuler|envoyer|crear|cancelar|enviar|kreye|anile|voye)\b/iu,
 explanation:/\b(explain|describe|tell me|detail|explique|décris|explica|describe|esplike|eksplike)\b/iu,
 correction:/\b(actually|rather|instead|i mean|sorry|no wait|en fait|plutôt|je veux dire|mejor|en realidad|digo| pito|ann di|mwen vle di)\b/iu,
}
const unfinished=/(?:\b(?:and|or|but|because|if|when|to|with|the|a|an|of|um|uh|erm|well|actually|instead|mean|et|ou|mais|parce que|que|donc|euh|avec|de|le|la|un|une|y|o|pero|porque|entonces|eh|con|el|una|ak|epi|men|paske|si|pou|nan|an|yon|è|mwen)\b|[,;:—…]|\.\.\.)$/iu
const cue=/(?:that's all|that is all|go ahead|over to you|c'est tout|à toi|eso es todo|adelante|se tout|ou mèt reponn)[.!?\s]*$/iu
const languageHints:Record<string,RegExp>={
 en:/\b(the|what|how|please|because|with|want|explain|you|my)\b/giu,
 fr:/\b(je|vous|nous|pourquoi|comment|avec|merci|bonjour|veuillez|explique|parce)\b/giu,
 es:/\b(yo|usted|nosotros|cómo|porque|gracias|hola|quiero|explica|favor|para)\b/giu,
 ht:/\b(mwen|ou|nou|kijan|kisa|paske|poukisa|tanpri|bonjou|vle|eksplike)\b/giu
}
export type SemanticState={revision:number;hypotheses:{intent:Intent;score:number}[];entities:string[];constraints:string[];languageHints:string[];incomplete:boolean;explicitEnd:boolean;corrected:boolean;completionHints:string[];uncertainty:'high'|'moderate';length:number}
export function semantics(raw:string,previous='',revision=1):SemanticState{
 const text=raw.trim().slice(0,2000),base=text.replace(/[.!?]+$/,'').trim()
 const hypotheses=(Object.entries(patterns) as [Exclude<Intent,'unknown'>,RegExp][]).filter(([,v])=>v.test(text)).map(([intent])=>({intent,score:intent==='correction'?3:intent==='calculation'||intent==='action'?2:1})).sort((a,b)=>b.score-a.score)
 const shortComplete=/^(?:yes|no|hello|hi|thanks|stop|oui|non|bonjour|merci|sí|hola|gracias|wi|non|bonjou|mèsi)[.!?]*$/iu.test(text)
 const incomplete=!shortComplete&&!cue.test(text)&&(unfinished.test(base)||base.split(/\s+/).length<3&&!/[.!?]$/.test(text))
 const corrected=patterns.correction.test(text)||(!!previous&&!text.startsWith(previous)&&previous!==text)
 return {revision,hypotheses:hypotheses.length?hypotheses.slice(0,3):[{intent:'unknown',score:0}],entities:[...text.matchAll(/(?:\$\s?\d[\d,.]*|\b\d+(?:[.,]\d+)?%?|\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+)+\b)/g)].slice(0,12).map(m=>m[0]),constraints:(text.match(/\b(?:not|never|only|without|no|except|sans|seulement|sin|solo|pa|sèlman)\b[^.!?,;]{0,50}/giu)||[]).slice(0,8),languageHints:Object.entries(languageHints).filter(([,p])=>(text.match(p)||[]).length>=2).map(([lang])=>lang),incomplete,explicitEnd:cue.test(text),corrected,completionHints:unfinished.test(base)?['additional clause or detail']:hypotheses[0]?.intent==='calculation'?['operand or requested result']:hypotheses[0]?.intent==='action'?['object or constraints']:[],uncertainty:incomplete||corrected||hypotheses.length!==1?'high':'moderate',length:text.length}
}
/** Adaptive energy detector. Floor updates only during quiet; no claims of speaker identity. */
export class SemanticEndpoint {
 noise=0.006;quietMs=0;heard=false;durationMs=0;onsetMs=0;cadenceMs=0;state:SemanticState=semantics('');private text='';private modelWait=false
 constructor(private sensitivity=1, private patience: 'balanced'|'patient'='balanced'){}
 transcript(text:string){if(text!==this.text){this.state=semantics(text,this.text,this.state.revision+1);this.text=text;this.modelWait=false}return this.state}
 modelInference(text:string,completion:string){if(text.trim()===this.text.trim())this.modelWait=completion!=='possibly_complete'}
 frame(rms:number,ms:number){
  ms=Math.max(0,Math.min(250,ms));this.durationMs+=ms
  const threshold=Math.max(0.008,Math.min(0.09,this.noise*3.2))*this.sensitivity
  const loud=rms>threshold
  let onset=false
  if(loud){this.onsetMs+=ms;if(this.onsetMs>=120){if(!this.heard){this.heard=true;onset=true}else if(this.quietMs>150)this.cadenceMs=Math.min(1800,0.65*this.cadenceMs+0.35*this.quietMs);this.quietMs=0}}
  else{this.onsetMs=0;this.quietMs+=ms;this.noise=0.98*this.noise+0.02*Math.min(rms,threshold/Math.max(0.5,this.sensitivity))}
  return {onset,loud,threshold}
 }
 thresholdMs(){
  if(this.state.explicitEnd&&!this.modelWait)return 850
  // Local conversational capture waits through natural thinking pauses. The model may extend, never shorten.
  if(this.patience==='patient'){
   const base=this.state.length===0?3500:this.state.incomplete||this.state.corrected||this.modelWait?4500:3000
   return Math.min(6500,base+Math.round(this.cadenceMs*1.5))
  }
  const base=this.state.length===0?1800:this.state.incomplete||this.state.corrected||this.modelWait?3000:1450
  return Math.min(4800,base+this.cadenceMs)
 }
 endpoint(){return this.heard&&this.onsetMs===0&&this.quietMs>=this.thresholdMs()}
 review(final:string,forced=false,confidence?:number){const s=semantics(final);return forced||(this.modelWait&&final.trim()===this.text.trim())||s.incomplete||(!s.explicitEnd&&s.corrected&&s.length<12)||(typeof confidence==='number'&&confidence>0&&confidence<0.45)}
}
/** A partial revision can prepare read-only data only. Superseded promises never commit. */
export class SpeculativePreparation<T>{
 private timer:ReturnType<typeof setTimeout>|undefined;private active:AbortController|undefined;private revision=0;private text='';private ready:{text:string;value:T}|undefined;private attempts=0
 constructor(private prepare:(text:string,signal:AbortSignal)=>Promise<T>,private changed?:(status:'idle'|'preparing'|'ready'|'cancelled'|'unavailable')=>void,private delay=650,private onReady?:(text:string,value:T)=>void){}
 update(text:string){
  text=text.trim().slice(0,2000);if(text===this.text)return
  this.cancel(false);this.text=text;const rev=this.revision
  if(text.length<12||this.attempts>=4)return
  this.timer=setTimeout(async()=>{if(rev!==this.revision)return;const ctrl=new AbortController();this.active=ctrl;this.attempts++;this.changed?.('preparing')
   try{const value=await this.prepare(text,ctrl.signal);if(!ctrl.signal.aborted&&rev===this.revision){this.ready={text,value};this.changed?.('ready');this.onReady?.(text,value)}}catch{if(!ctrl.signal.aborted&&rev===this.revision)this.changed?.('unavailable')}
  },this.delay)
 }
 confirm(text:string):T|undefined{const v=this.ready?.text===text.trim()?this.ready.value:undefined;this.cancel();return v}
 cancel(reset=true){const pending=!!this.timer||!!this.active;clearTimeout(this.timer);this.timer=undefined;this.active?.abort();this.active=undefined;this.ready=undefined;this.revision++;if(reset){this.text='';this.attempts=0}if(pending)this.changed?.('cancelled')}
}
