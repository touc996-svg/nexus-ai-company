import {lstatSync,realpathSync,readFileSync,rmdirSync,unlinkSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {readLocalConfig} from '../backend/local-config.ts'
readLocalConfig(process.env.NEXUS_LOCAL_CONFIG||'.env.local')
if(process.argv[2]!=='--confirm-stopped'||process.env.DATABASE_URL)throw Error('Stop all embedded backend and maintenance processes, then use --confirm-stopped. Not for PostgreSQL.')
const directory=realpathSync(process.env.NEXUS_DATA||'.nexus'),lock=join(directory,'.embedded-open'),owner=join(lock,'owner'),recovery=join(directory,'.embedded-recovery')
// Serialize independent recovery processes; normal opens continue to fail while
// the original lock exists, and may proceed only after its atomic removal.
mkdirSync(recovery,{mode:0o700})
try{
 if(!lstatSync(lock).isDirectory()||!lstatSync(owner).isFile())throw Error('Unexpected lock format; inspect manually.')
 const pid=Number(readFileSync(owner,'utf8'))
 if(!Number.isSafeInteger(pid)||pid<1)throw Error('Invalid owner PID; inspect manually.')
 try{process.kill(pid,0);throw Error('Owner PID is alive or reused; do not remove the lock.')}catch(e){if((e as NodeJS.ErrnoException).code!=='ESRCH')throw e}
 unlinkSync(owner);rmdirSync(lock)
 console.log('Removed stale owner lock only; database and encryption key unchanged.')
}finally{rmdirSync(recovery)}
