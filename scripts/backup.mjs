import {spawn} from 'node:child_process'
const action=process.argv[2]||'create'
if(!process.env.RESTIC_REPOSITORY||!process.env.RESTIC_PASSWORD_FILE)throw Error('Set RESTIC_REPOSITORY and RESTIC_PASSWORD_FILE')
const env={...process.env}
function command(cmd,args,options={}){
 const p=spawn(cmd,args,{env,stdio:'inherit',...options})
 const done=new Promise((resolve,reject)=>{p.once('error',reject);p.once('exit',code=>code===0?resolve():reject(Error(cmd+' failed')))})
 return {p,done}
}
if(action==='check')await command('restic',['check','--read-data']).done
else if(action==='create'){
 if(!env.DATABASE_URL)throw Error('Set DATABASE_URL for PostgreSQL backup')
 env.PGDATABASE=env.DATABASE_URL
 const dump=command('pg_dump',['--format=custom','--no-owner'],{stdio:['ignore','pipe','inherit']})
 const backup=command('restic',['backup','--stdin','--stdin-filename','nexus.dump','--tag','nexus-postgresql'],{stdio:['pipe','inherit','inherit']})
 dump.p.stdout.pipe(backup.p.stdin)
 backup.p.stdin.on('error',()=>dump.p.kill('SIGTERM'))
 try{await Promise.all([dump.done,backup.done]);console.log('Encrypted backup completed. Keep the matching Nexus key in your secret manager.')}catch(e){dump.p.kill('SIGTERM');backup.p.kill('SIGTERM');throw e}
}else throw Error('Use create or check. Restore only into a separate database as described in docs/operations.md.')
