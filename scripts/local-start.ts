import {existsSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {connect} from 'node:net'
import {readLocalConfig} from '../backend/local-config.ts'
import {config} from '../backend/config.ts'
import {authDeliveryEnabled} from '../backend/delivery.ts'
import {kokoroSettings} from '../backend/production-voice.ts'
import {billingConfig} from '../backend/billing.ts'
import {otelExporterConfig} from '../backend/otel.ts'
readLocalConfig(process.env.NEXUS_LOCAL_CONFIG||'.env.nexus-local')
const defaults={AI_PROVIDER:'ollama',AI_MODEL:'qwen3:4b',NEXUS_VOICE_MODEL:'qwen2.5:3b',NEXUS_EMBEDDING_MODEL:'nomic-embed-text:latest',AI_INPUT_PRICE_PER_MILLION:'0',AI_OUTPUT_PRICE_PER_MILLION:'0'}
if(!process.env.AI_PROVIDER||process.env.AI_PROVIDER==='ollama')for(const [key,value] of Object.entries(defaults))process.env[key]??=value
const whisper=homedir()+'/.nexus-models/ggml-base.bin'
if(!process.env.NEXUS_WHISPER_MODEL&&existsSync(whisper))process.env.NEXUS_WHISPER_MODEL=whisper
const settings=config()
// Validate optional service configuration before opening the database.
kokoroSettings();billingConfig(settings.origin);otelExporterConfig()
if(settings.ai.provider==='ollama'){
 try{
  const url=new URL(settings.ai.url)
  if(!['127.0.0.1','localhost','[::1]'].includes(url.hostname)||url.username||url.password)throw Error('not loopback')
  const r=await fetch(new URL('/api/tags',url),{redirect:'error',signal:AbortSignal.timeout(2000)})
  if(!r.ok||!r.body)throw Error('unavailable')
  const reader=r.body.getReader();let size=0;const chunks:Uint8Array[]=[]
  try{while(true){const p=await reader.read();if(p.done)break;size+=p.value.length;if(size>262144)throw Error('limit');chunks.push(p.value)}}finally{await reader.cancel().catch(()=>{})}
  const list=JSON.parse(Buffer.concat(chunks).toString('utf8'))
  const models=new Set((list.models||[]).map((m:any)=>m.name))
  console.log('Ollama responds; primary model '+(models.has(settings.ai.model)?'present':'missing')+', voice model '+(models.has(settings.ai.voiceModel||settings.ai.model)?'present':'missing'))
  if(!process.env.NEXUS_VISION_MODEL&&models.has('moondream:latest'))process.env.NEXUS_VISION_MODEL='moondream:latest'
 }catch{console.warn('Ollama local model inventory unavailable; workspace can still start.')}
}
const executable=(name:string)=>name.includes('/')?existsSync(name):(process.env.PATH||'').split(':').some(p=>p&&existsSync(join(p,name)))
console.log('Whisper model / executable / FFmpeg: '+[!!settings.media.whisperModel&&existsSync(settings.media.whisperModel),executable(settings.media.whisperPath||'whisper-cli'),executable(settings.media.ffmpegPath||'ffmpeg')].map(v=>v?'present':'missing').join(' / '))
console.log('Sherpa interpreter and model paths: '+(process.env.NEXUS_SHERPA_PYTHON&&process.env.NEXUS_SHERPA_MODEL&&existsSync(process.env.NEXUS_SHERPA_PYTHON)&&existsSync(process.env.NEXUS_SHERPA_MODEL)?'present, transcription untested':'missing'))
const port=Number(process.env.NEXUS_KOKORO_PORT)
if(Number.isInteger(port)&&port>=1024&&port<=65535&&process.env.NEXUS_KOKORO_TOKEN){
 const listening=await new Promise<boolean>(resolve=>{const socket=connect(port,'127.0.0.1');const done=(ok:boolean)=>{socket.destroy();resolve(ok)};socket.setTimeout(1000);socket.once('timeout',()=>done(false));socket.once('error',()=>done(false));socket.once('connect',()=>done(true))})
 console.log('Kokoro loopback port: '+(listening?'listening; synthesis untested':'unavailable'))
}else console.log('Kokoro not configured')
console.log('Resend authentication delivery: '+(authDeliveryEnabled(settings.delivery,'email')?'configured; live delivery untested':'not configured'))
await import('../server.ts')
