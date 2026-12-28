import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {openStore,scope} from '../backend/db.ts'
import {vault} from '../backend/security.ts'
import {issue} from '../backend/accounts.ts'
import {hub,envelope} from '../backend/hub.ts'
import {voiceActions} from '../backend/production-voice.ts'
import {day,instant} from '../lib/hub.ts'
const db=await openStore(undefined,':memory:'),box=vault(randomBytes(32)),now=Date.now(),office='tire'
try{
 const newUser=async(role:string)=>db.tx(async q=>{const login=randomUUID();const [p]=await q("INSERT INTO people(login,display_box,password_hash) VALUES($1,$2,'hash') RETURNING id",[login,box.seal('name:'+login,'Fixture')]);if(role!=='customer')await q('INSERT INTO members(office,uid,role,active) VALUES($1,$2,$3,true)',[office,p.id,role]);return {uid:Number(p.id),cookie:await issue(q,p.id,'',now,true)}})
 const customer=await newUser('customer'),manager=await newUser('manager'),employee=await newUser('employee')
 const customerOp=async(command:object)=>db.tx(async q=>{const [p]=await q('SELECT revision FROM people WHERE id=$1',[customer.uid]);return hub(q,box,{...customer,office:'',now,body:envelope.parse({revision:p.revision,command})})})
 assert.ok(!(await customerOp({op:'connect',pid:office})).error)
 const slot=instant(day(now,3),10)
 const booked=await customerOp({op:'book',pid:office,service:0,slot});assert.ok(booked.id&&!booked.error)
 const session=randomUUID();await db.tx(async q=>{await scope(q,manager.uid,office);await q("INSERT INTO nexus_voice_sessions(id,office,uid,transport,status,language,started_at) VALUES($1,$2,$3,'browser','connected','en-US',$4)",[session,office,manager.uid,now])})
 const api=voiceActions(db,box),action=async(text:string)=>{const a=await api(manager.cookie,manager.uid,office,now,{op:'prepare',sessionId:session,text}) as any;assert.equal(a.matched,true);const b=await api(manager.cookie,manager.uid,office,now,{op:'confirm',sessionId:session,id:a.id}) as any;assert.equal(b.status,'completed')}
 await action('assign appointment: '+booked.id+' to '+employee.uid)
 await action('appointment eta: '+booked.id+' '+new Date(slot+9000000).toISOString())
 await action('reschedule appointment: '+booked.id+' '+new Date(instant(day(now,4),10)).toISOString())
 await action('cancel appointment: '+booked.id)
 await db.tx(async q=>{await scope(q,manager.uid,office);const [r]=await q('SELECT active,assignee FROM bookings WHERE office=$1 AND id=$2',[office,booked.id]);assert.equal(r.active,false);assert.equal(r.assignee,employee.uid)})
 console.log('Voice appointment smoke: actual assign, ETA, reschedule and cancellation all passed.')
}finally{await db.close()}
