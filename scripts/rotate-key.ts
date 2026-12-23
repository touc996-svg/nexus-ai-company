import {Pool} from 'pg'
import {vault} from '../backend/security.ts'
import {rotateRecords} from '../backend/maintenance.ts'
const {DATABASE_URL,NEXUS_KEY,NEXUS_NEXT_KEY}=process.env
if(!DATABASE_URL||![NEXUS_KEY,NEXUS_NEXT_KEY].every(k=>k&&/^[a-fA-F0-9]{64}$/.test(k))||NEXUS_KEY===NEXUS_NEXT_KEY)throw Error('Provide the maintenance database URL, existing key and a different 32-byte key in hex')
if(process.argv[2]!=='--maintenance-window')throw Error('Stop web servers and workers, create a backup, then use --maintenance-window')
const pool=new Pool({connectionString:DATABASE_URL}),client=await pool.connect()
try{
 await client.query('BEGIN')
 const {rows:[role]}=await client.query('SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user')
 if(!role.rolsuper&&!role.rolbypassrls)throw Error('Use the dedicated maintenance role with complete database access')
 await client.query('SELECT pg_advisory_xact_lock(54472010)')
 const count=await rotateRecords(async(s,a)=>(await client.query(s,a)).rows,vault(Buffer.from(NEXUS_KEY!,'hex')),vault(Buffer.from(NEXUS_NEXT_KEY!,'hex')))
 await client.query('COMMIT')
 console.log('Rotated '+count+' protected fields. Update the deployment key to NEXUS_NEXT_KEY before restarting services.')
}catch(e){await client.query('ROLLBACK');throw e}finally{client.release();await pool.end()}
