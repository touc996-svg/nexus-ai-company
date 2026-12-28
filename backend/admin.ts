import { loadKey,token,digest,vault } from './security.ts'
import { openStore,audit } from './db.ts'
import { invite } from './accounts.ts'
import { directory } from './directory.ts'
import { provider } from '../lib/hub.ts'
import { disableAccount } from './administration.ts'

const [cmd, office, role, login] = process.argv.slice(2)
const url = process.env.DATABASE_URL
if (process.env.NODE_ENV === 'production' && !url) throw Error('A database URL is required')
const memoryVault=(!url||process.env.NEXUS_KEY)?vault(loadKey(process.env.NEXUS_DATA || '.nexus', process.env.NEXUS_KEY)):undefined
const db = await openStore(url, process.env.NEXUS_DATA || '.nexus', cmd === 'migrate',memoryVault)
try {
  if(cmd==='invite')await db.tx(directory)
  if(cmd==='migration-recovery'){
    if(!office||process.env.NEXUS_CONFIRM_MIGRATION_RECOVERY!==office)throw Error('Independently verify the account owner and set NEXUS_CONFIRM_MIGRATION_RECOVERY to the exact login.')
    const code=token(),now=Date.now()
    await db.tx(async q=>{
      const [p]=await q('SELECT id FROM people WHERE login=$1 AND protected_login AND NOT disabled FOR UPDATE',[office])
      if(!p)throw Error('Account is not eligible for migration recovery')
      await q('DELETE FROM recovery_codes WHERE uid=$1 AND expires IS NOT NULL',[p.id])
      await q('INSERT INTO recovery_codes(uid,digest,expires) VALUES($1,$2,$3)',[p.id,digest(code),now+900000])
      await audit(q,p.id,'account.migration_recovery_issued')
    })
    console.log('Single-use migration recovery credential, valid 15 minutes; share only through an independently verified private channel:')
    console.log(code)
  }

  if(cmd==='disable-account'){
    const target=office
    if(!target||process.env.NEXUS_CONFIRM_DISABLE_ACCOUNT!==target)
      throw Error('Set NEXUS_CONFIRM_DISABLE_ACCOUNT to the exact account login to confirm disablement')
    const disabled=await db.tx(q=>disableAccount(q,target,Date.now()))
    if(!disabled)throw Error('Account was not found or is already disabled')
    console.log('Account disabled; sessions, memberships, recovery credentials, and passkeys revoked. Business records were preserved.')
  }
  if (
    cmd === 'invite' &&
    provider(office) &&
    login &&
    (role === 'employee' || role === 'manager' || role === 'customer')
  ) {
    const code = await db.tx((q) => invite(q, office, role, login, Date.now()))
    console.log('Single-use code for ' + login + ' at ' + provider(office).name + ' (24 hours)')
    console.log(code)
  } else if (cmd === 'migrate') console.log('Nexus database ready')
  else if(cmd==='disable-account'||cmd==='migration-recovery'){}
  else
    throw Error('Usage: npm run invite -- <provider> <manager|employee|customer> <existing-username>, or node --import tsx backend/admin.ts disable-account <login> with exact NEXUS_CONFIRM_DISABLE_ACCOUNT')
} finally {
  await db.close()
}
