import {lstatSync,openSync,fstatSync,closeSync,readFileSync,constants} from 'node:fs'
import {parseEnv} from 'node:util'
/** Local operator-created private dotenv file. Never execute it as shell code. */
export function readLocalConfig(path:string,env:NodeJS.ProcessEnv=process.env){
 if(env.NODE_ENV==='production')return false
 try{lstatSync(path)}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return false;throw e}
 const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
 try{
  const stat=fstatSync(fd)
  if(!stat.isFile()||stat.size>65536||(stat.mode&0o077)!==0||(typeof process.getuid==='function'&&stat.uid!==process.getuid()))throw Error('Local configuration must be an owner-only regular file (chmod 600)')
  const parsed=parseEnv(readFileSync(fd,'utf8'))
  for(const [key,value] of Object.entries(parsed))if(/^(?:NEXUS_|AI_|OLLAMA_|RESEND_|EMAIL_|OPENAI_|AZURE_AI_|GEMINI_|ANTHROPIC_|VOICE_|TWILIO_|STRIPE_|OIDC_|PUSH_|VAPID_|OTEL_|CONNECTOR_|INTEGRATIONS_JSON$|PORT$|DATABASE_URL$|REDIS_URL$)/.test(key)&&env[key]===undefined)env[key]=value
  return true
 }finally{closeSync(fd)}
}
