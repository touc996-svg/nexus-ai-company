import {requireAccess,type SQL} from './db.ts'
import type {Vault} from './security.ts'

export async function rotateRecords(q:SQL,oldBox:Vault,newBox:Vault){
 const [check]=await q('SELECT sentinel FROM key_check WHERE id FOR UPDATE')
 requireAccess(check&&oldBox.open('config',check.sentinel)==='nexus','wrong_key')
 let count=0
 const specs:[string,string,string,(r:any)=>string][]=[
  ['people','id','display_box',r=>'name:'+r.login],['people','id','otp_box',r=>'otp:'+r.id],
  ['sessions','digest','pending_box',r=>'otp:'+r.uid],['sso_flows','digest','sealed',r=>'flow:'+r.digest],
  ['bookings','id','payload',r=>'job:'+r.id],['reminders','id','payload',r=>'reminder:'+r.uid+':'+r.id],
  ['activity','id','payload',r=>'activity:'+(r.office||'')+':'+r.stamp],
  ['knowledge','id','payload',r=>'knowledge:'+r.id],['handoffs','id','payload',r=>'handoff:'+r.id],
  ['outbox','id','payload',r=>'outbox:'+r.id],['callback_receipts','id','payload',r=>'callback:'+r.id],
 ]
 for(const [table,id,column,purpose] of specs){
  const rows=await q('SELECT * FROM '+table+' WHERE '+column+' IS NOT NULL FOR UPDATE')
  for(const row of rows){const context=purpose(row),value=oldBox.open(context,row[column]);await q('UPDATE '+table+' SET '+column+'=$1 WHERE '+id+'=$2',[newBox.seal(context,value),row[id]]);count++}
 }
 for(const row of await q('SELECT * FROM contacts FOR UPDATE')){
  const purpose='contact:'+row.uid+':'+row.channel,value=oldBox.open(purpose,row.payload)
  await q('UPDATE contacts SET payload=$1 WHERE uid=$2 AND channel=$3',[newBox.seal(purpose,value),row.uid,row.channel]);count++
 }
 await q('UPDATE key_check SET sentinel=$1 WHERE id',[newBox.seal('config','nexus')])
 return count
}
