import {spawn} from 'node:child_process'
const children=[spawn(process.execPath,['--import','tsx','server.ts'],{stdio:'inherit'}),spawn('caddy',['run','--config','deploy/Caddyfile','--adapter','caddyfile'],{stdio:'inherit'})]
let stopping=false
function stop(code){if(stopping)return;stopping=true;for(const child of children)child.kill('SIGTERM');setTimeout(()=>process.exit(code),10000).unref()}
for(const child of children){child.once('error',()=>stop(1));child.once('exit',code=>{if(!stopping)stop(code||1);if(children.every(c=>c.exitCode!==null))process.exit(code||0)})}
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>stop(0))
