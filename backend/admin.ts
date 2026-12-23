import { loadKey } from './security.ts'
import { openStore } from './db.ts'
import { invite } from './accounts.ts'
import { directory } from './directory.ts'
import { provider } from '../lib/hub.ts'
import { disableAccount } from './administration.ts'

const [cmd, office, role, login] = process.argv.slice(2)
const url = process.env.DATABASE_URL
if (process.env.NODE_ENV === 'production' && !url) throw Error('A database URL is required')
if (!url) loadKey(process.env.NEXUS_DATA || '.nexus', process.env.NEXUS_KEY)
const db = await openStore(url, process.env.NEXUS_DATA || '.nexus', cmd === 'migrate')
try {
  if(cmd==='invite')await db.tx(directory)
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
  else if(cmd==='disable-account'){}
  else
    throw Error('Usage: npm run invite -- <provider> <manager|employee|customer> <existing-username>, or node --import tsx backend/admin.ts disable-account <login> with exact NEXUS_CONFIRM_DISABLE_ACCOUNT')
} finally {
  await db.close()
}
