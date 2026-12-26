import {transcriptDisagreement} from './voice-lifecycle'
import {SemanticEndpoint} from '../lib/voice-semantics'
/** Bounded microphone capture with optional speech onset notification. Audio is sent only to the app's own API. */
export function encodeVoiceWav(samples: Float32Array, rate: number): string {
  const count=Math.floor(samples.length*16000/rate)
  const bytes=new Uint8Array(44+count*2), view=new DataView(bytes.buffer)
  const tag=(offset:number,text:string)=>{for(let i=0;i<text.length;i++)bytes[offset+i]=text.charCodeAt(i)}
  tag(0,'RIFF');view.setUint32(4,bytes.length-8,true);tag(8,'WAVE');tag(12,'fmt ')
  view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true)
  view.setUint32(24,16000,true);view.setUint32(28,32000,true);view.setUint16(32,2,true);view.setUint16(34,16,true)
  tag(36,'data');view.setUint32(40,count*2,true)
  for(let i=0;i<count;i++){
    const a=Math.floor(i*rate/16000),b=Math.min(samples.length,Math.max(a+1,Math.floor((i+1)*rate/16000)))
    let sum=0;for(let j=a;j<b;j++)sum+=samples[j]
    view.setInt16(44+i*2,Math.round(Math.max(-1,Math.min(1,sum/(b-a)))*32767),true)
  }
  let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192))
  return btoa(binary)
}
export function localRecognition(transcribe:(data:string,signal:AbortSignal)=>Promise<string>, onSpeech?:()=>void, streaming?:{id:string;office:string;uid:number},onLevel?:(rms:number)=>void, fallback?:()=>void,sensitivity=1,verifyRecognition=false,patience:'balanced'|'patient'='patient'){
  let generation=0, cleanup=()=>{}, activeController:AbortController|undefined,activeEndpoint:SemanticEndpoint|undefined,finishCapture:(()=>void)|undefined
  const recognition={
    finishTurn(){finishCapture?.()},
    applyInference(text:string,completion:string){activeEndpoint?.modelInference(text,completion)},
    onresult:null as ((event:any)=>void)|null,
    onerror:null as ((event:any)=>void)|null,
    onend:null as (()=>void)|null,
    abort(){generation++;finishCapture=undefined;activeController?.abort();cleanup();cleanup=()=>{};recognition.onend?.()},
    start(){
      finishCapture=undefined;const ticket=++generation;activeController?.abort();const controller=new AbortController();activeController=controller
      void (async()=>{
        let stream:MediaStream|undefined,context:AudioContext|undefined, socket:WebSocket|undefined
        let finalText:Promise<string>|undefined;const endpoint=new SemanticEndpoint(sensitivity,patience);activeEndpoint=endpoint
        let resolveFinal:(text:string)=>void=()=>{}, rejectFinal:(error:Error)=>void=()=>{}
        try{
          stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true}})
          if(ticket!==generation){stream.getTracks().forEach(t=>t.stop());return}
          if(streaming){
            const url=new URL('/api/voice/stream',location.href);url.protocol=location.protocol==='https:'?'wss:':'ws:'
            socket=new WebSocket(url);const ws=socket
            cleanup=()=>{ws.close();stream?.getTracks().forEach(t=>t.stop())}
            finalText=new Promise<string>((resolve,reject)=>{resolveFinal=resolve;rejectFinal=reject});void finalText.catch(()=>{})
            await new Promise<void>((resolve,reject)=>{
              const timeout=setTimeout(()=>reject(Error('stream timeout')),10000)
              ws.onopen=()=>ws.send(JSON.stringify(streaming))
              ws.onerror=()=>{clearTimeout(timeout);reject(Error('stream unavailable'));rejectFinal(Error('stream unavailable'))}
              ws.onclose=()=>{clearTimeout(timeout);reject(Error('stream closed'));rejectFinal(Error('stream closed'))}
              ws.onmessage=e=>{try{const msg=JSON.parse(e.data);if(msg.type==='ready'){clearTimeout(timeout);resolve()}
                else if(msg.type==='partial'&&ticket===generation){endpoint.transcript(String(msg.text));recognition.onresult?.({results:[Object.assign([{transcript:String(msg.text)}],{isFinal:false})]})}
                else if(msg.type==='final')resolveFinal(String(msg.text))
              }catch{reject(Error('invalid stream'));rejectFinal(Error('invalid stream'))}}
            })
            if(ticket!==generation){ws.close();stream.getTracks().forEach(t=>t.stop());return}
          }
          context=new AudioContext();const ctx=context
          const source=ctx.createMediaStreamSource(stream),processor=ctx.createScriptProcessor(2048,1,1),mute=ctx.createGain();mute.gain.value=0
          let chunks:Float32Array[]=[],length=0,elapsed=0,finished=false,lastLevel=0,bufferExceeded=false
          let preRoll:Float32Array[]=[],preRollLength=0
          const release=()=>{onLevel?.(0);processor.onaudioprocess=null;source.disconnect();processor.disconnect();mute.disconnect();stream?.getTracks().forEach(t=>t.stop());void ctx.close().catch(()=>{})}
          cleanup=()=>{release();socket?.close()}
          const finish=async(forced=false)=>{
            if(finished||ticket!==generation)return;finished=true;finishCapture=undefined;release();cleanup=()=>{socket?.close()}
            try{
              if(endpoint.heard){const samples=new Float32Array(length);let offset=0;for(const chunk of chunks){samples.set(chunk,offset);offset+=chunk.length}
                let text='',alternative='',review=forced
                if(socket){
                  try{if(socket.readyState!==WebSocket.OPEN)throw Error('stream unavailable');socket.send('finish');text=await Promise.race([finalText!,new Promise<string>((_,reject)=>setTimeout(()=>reject(Error('final transcript timeout')),10000))])}catch(error){if(!fallback||bufferExceeded||!samples.length)throw error}
                  if(fallback&&!bufferExceeded&&samples.length&&(verifyRecognition||!text)){
                    try{const second=await transcribe(encodeVoiceWav(samples,ctx.sampleRate),controller.signal)
                      if(!text){text=second;review=true;fallback()}
                      else if(!second.trim()||transcriptDisagreement(text,second)){alternative=second;review=true}
                    }catch{if(!text)throw Error('recognition unavailable');if(verifyRecognition)review=true}
                  }else if(verifyRecognition&&(bufferExceeded||!fallback))review=true
                }else text=await transcribe(encodeVoiceWav(samples,ctx.sampleRate),controller.signal)
                if(ticket===generation&&text)recognition.onresult?.({alternative,needsReview:endpoint.review(text,review),results:[Object.assign([{transcript:text}],{isFinal:true})]})
              }
            }catch{if(ticket===generation){if(streaming&&fallback){streaming=undefined;fallback()}recognition.onerror?.({error:'local-transcription'})}}
            finally{socket?.close();if(ticket===generation)recognition.onend?.()}
          }
          finishCapture=()=>{void finish()};
          processor.onaudioprocess=event=>{
            if(finished||ticket!==generation)return
            const input=event.inputBuffer.getChannelData(0);elapsed+=input.length;let energy=0;for(const v of input)energy+=v*v
            const rms=Math.sqrt(energy/input.length);const decision=endpoint.frame(rms,input.length/ctx.sampleRate*1000)
            if(performance.now()-lastLevel>=100){lastLevel=performance.now();onLevel?.(rms)}
            if(decision.onset)onSpeech?.()
            if(socket){
              if(socket.readyState!==WebSocket.OPEN||socket.bufferedAmount>65536){void finish(true);return}
              const sendFrame=(frame:Float32Array)=>{
                const wav=atob(encodeVoiceWav(frame,ctx.sampleRate)), pcm=new Uint8Array(wav.length-44)
                for(let i=0;i<pcm.length;i++)pcm[i]=wav.charCodeAt(i+44)
                socket!.send(pcm)
              }
              // Don't feed indefinite room noise to the recognizer before speech onset.
              // Keep a bounded pre-roll so onset detection never clips the first phoneme.
              if(!endpoint.heard){preRoll.push(new Float32Array(input));preRollLength+=input.length;while(preRoll.length>1&&preRollLength>ctx.sampleRate*.45){preRollLength-=preRoll.shift()!.length}}
              else {for(const prior of preRoll)sendFrame(prior);preRoll=[];preRollLength=0;sendFrame(input)}
            }
            if(!socket||fallback&&!bufferExceeded){chunks.push(new Float32Array(input));length+=input.length;if(socket&&length>ctx.sampleRate*28){bufferExceeded=true;chunks=[];length=0}}
            if(!endpoint.heard){while(chunks.length>1&&length>ctx.sampleRate*0.35){length-=chunks.shift()!.length}}
            const capped=elapsed>=ctx.sampleRate*(socket?60:28)
            if(capped||endpoint.endpoint()||(!endpoint.heard&&elapsed>=ctx.sampleRate*12))void finish(capped)
          }
          source.connect(processor);processor.connect(mute);mute.connect(ctx.destination);await ctx.resume()
        }catch{if(ticket===generation){cleanup();cleanup=()=>{};socket?.close();stream?.getTracks().forEach(t=>t.stop());if(context&&context.state!=='closed')void context.close().catch(()=>{});if(streaming&&fallback){streaming=undefined;fallback()}recognition.onerror?.({error:'microphone'});recognition.onend?.()}}
      })()
    }
  }
  return recognition
}
