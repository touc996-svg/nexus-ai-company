import { loadKey } from './security.ts'
import { openStore } from './db.ts'
import { invite } from './accounts.ts'
import { provider } from '../lib/hub.ts'

const [cmd, office, role, login] = process.argv.slice(2)
const url = process.env.DATABASE_URL
if (process.env.NODE_ENV === 'production' && !url) throw Error('A database URL is required')
if (!url) loadKey(process.env.NEXUS_DATA || '.nexus', process.env.NEXUS_KEY)
const db = await openStore(url, process.env.NEXUS_DATA || '.nexus', cmd === 'migrate')
try {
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
  else
    throw Error('Usage: npm run invite -- <provider> <manager|employee|customer> <existing-username>')
} finally {
  await db.close()
}
