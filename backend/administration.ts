import { audit,scope,type SQL } from './db.ts'

export async function disableAccount(q:SQL,login:string,now:number){
  const [user]=await q('SELECT id,disabled FROM people WHERE login=$1 FOR UPDATE',[login])
  if(!user||user.disabled)return false
  await scope(q,user.id)
  await q('UPDATE organizations SET revision=revision+1 WHERE id IN(SELECT office FROM members WHERE uid=$1 AND active)',[user.id])
  await q('UPDATE people SET disabled=true,otp_box=NULL,otp_step=-1 WHERE id=$1',[user.id])
  await q('UPDATE members SET active=false WHERE uid=$1',[user.id])
  await q('UPDATE invites SET used=$1 WHERE recipient=$2 AND used IS NULL',[now,user.id])
  await q('DELETE FROM sessions WHERE uid=$1',[user.id])
  await q('DELETE FROM recovery_codes WHERE uid=$1',[user.id])
  await q('DELETE FROM phone_sessions WHERE uid=$1',[user.id])
  await q('DELETE FROM nexus_passkeys WHERE uid=$1',[user.id])
  await audit(q,user.id,'account.disabled')
  return true
}
