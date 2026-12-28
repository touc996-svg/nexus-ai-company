/** Recovery only restarts capture, never replays a business action or model request. */
export class VoiceCaptureRecovery {
 private timer:ReturnType<typeof setTimeout>|undefined
 private failures=0
 reset(){this.failures=0;this.cancel()}
 cancel(){clearTimeout(this.timer);this.timer=undefined}
 schedule(start:()=>void,failed=false){
  this.cancel()
  if(failed)this.failures++
  if(this.failures>5)return false
  this.timer=setTimeout(()=>{this.timer=undefined;start()},failed?Math.min(4000,250*2**this.failures):180)
  return true
 }
}
export function resemblesPlayback(transcript:string,spoken:string){
 const normalize=(x:string)=>x.toLocaleLowerCase().replace(/[^\p{L}\p{N}\s]/gu,' ').replace(/\s+/g,' ').trim()
 const a=normalize(transcript),b=normalize(spoken)
 return a.length>=3&&b.includes(a)
}
export function captureAllowed(state:{active:boolean;paused:boolean;enabled:boolean;running:boolean;pendingAction:boolean;working:boolean;speaking:boolean;headset:boolean}){
 return state.active&&!state.paused&&state.enabled&&!state.running&&!state.pendingAction&&(!state.working&&!state.speaking||state.headset)
}

/** Conservative lexical evidence for headset interruption; not acoustic speaker identification. */
export class InterruptionGate {
 private previous='';private observations=0
 reset(){this.previous='';this.observations=0}
 observe(text:string,playback:string,final=false){
  const normalize=(s:string)=>s.normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{N}\s]/gu,' ').trim().replace(/\s+/g,' ')
  const clean=normalize(text), spoken=normalize(playback), words=clean.split(' ').filter(Boolean)
  if(!clean||resemblesPlayback(clean,spoken)||words.length>=3&&words.filter(w=>spoken.split(' ').includes(w)).length/words.length>=.85){this.reset();return false}
  const explicit=/^(stop|wait|pause|arrête|attends|para|espera|rete|tann)[.! ]*$/iu.test(clean)
  if(words.length<3&&!explicit){this.reset();return false}
  if(final){this.reset();return true}
  if(this.previous&&clean!==this.previous&&clean.startsWith(this.previous+' '))this.observations++
  else if(clean!==this.previous)this.observations=1
  this.previous=clean
  return this.observations>=2
 }
}
export function transcriptDisagreement(a:string,b:string){
 const words=(s:string)=>s.normalize('NFKC').toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu)||[]
 const x=words(a),y=words(b);if(!x.length||!y.length)return true
 // Normalized word edit distance, bounded transcripts (max 2000 chars).
 let row=Array.from({length:y.length+1},(_,i)=>i)
 for(let i=1;i<=x.length;i++){const next=[i];for(let j=1;j<=y.length;j++)next[j]=Math.min(next[j-1]+1,row[j]+1,row[j-1]+(x[i-1]===y[j-1]?0:1));row=next}
 return row[y.length]>0 // even one changed number/negation can be consequential
}

/** Joining explicitly continued speech preserves the full prior transcript and never silently truncates it. */
export function joinVoiceDraft(previous:string,next:string,limit=2000){
 const text=[previous.trim(),next.trim()].filter(Boolean).join(' ')
 return {text,overflow:text.length>limit}
}

export type VoiceRecognitionMode='hybrid'|'accuracy'|'streaming'
/** Select only advertised local engines; a browser fallback still requires consent. */
export function selectVoiceRecognition(mode:VoiceRecognitionMode,capabilities:{localTranscription?:boolean;streamingTranscription?:boolean}){
 const local=Boolean(capabilities.localTranscription)
 const streaming=Boolean(capabilities.streamingTranscription)&&(mode!=='accuracy'||!local)
 const verify=streaming&&local&&mode==='hybrid'
 const engine=verify?'Zipformer + Whisper review':streaming?'Zipformer streaming':local?'Local Whisper':'Browser recognition'
 return {local,streaming,verify,engine,notice:mode==='accuracy'&&!local?'Whisper unavailable; accuracy-first mode is not available.':mode==='hybrid'&&(!local||!streaming)?'Both local engines are not available; cross-checking is disabled.':null}
}
export function voiceVisualState(active:boolean,phase:string){
 if(!active)return 'standby'
 const normalized=phase.toLowerCase()
 return normalized.startsWith('speaking')?'speaking':normalized.startsWith('listening')?'listening':normalized.startsWith('processing')?'processing':normalized
}
