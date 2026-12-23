import { test,after } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { config } from '../backend/config.ts'
import { authenticator,vault } from '../backend/security.ts'
import { invite } from '../backend/accounts.ts'
import { scope } from '../backend/db.ts'
import { market,searchGoogleNews } from '../backend/market.ts'
process.env.NODE_ENV='test'
const {application}=await import('../server.ts')
const now=Date.now()
const opts=config({NODE_ENV:'test',PORT:'31957',NEXUS_DATA:':memory:',NEXUS_KEY:randomBytes(32).toString('hex')})
const {db,server,close}=await application(opts,()=>now)
server.listen(opts.port,'127.0.0.1')
await once(server,'listening')
after(close)
class Client {
  cookie = ''
  uid = 0
  office = ''
  secret = ''
  name = ''
  password = randomBytes(20).toString('hex')
  async request(path: string, data?: object, origin = opts.origin) {
    const res = await fetch(opts.origin + path, {
      method: data ? 'POST' : 'GET',
      headers: {
        cookie: this.cookie,
        'x-nexus': 'hub',
        'content-type': 'application/json',
        'x-nexus-account': String(this.uid),
        'x-nexus-office': this.office,
        origin,
      },
      body: data ? JSON.stringify(data) : undefined,
    })
    const next = res.headers.get('set-cookie')
    if (next) this.cookie = next.split(';')[0]
    return { status: res.status, body: (await res.json()) as any }
  }
  account(x: object) {
    return this.request('/api/account', x)
  }
  async register(login: string) {
    this.name = login
    assert.equal(
      (await this.account({ op: 'register', login, name: 'Test ' + login, password: this.password }))
        .status,
      200,
    )
    this.uid = (await this.request('/api/session')).body.user.id
    return this
  }
  async mfa() {
    const setup = await this.account({ op: 'setup' })
    assert.equal(setup.status, 200)
    this.secret = setup.body.secret
    return this.account({ op: 'verify', code: this.otp() })
  }
  otp() {
    return authenticator(this.name, this.secret).generate({ timestamp: now })
  }
  async read() {
    const r = await this.request('/api/hub')
    assert.equal(r.status, 200, JSON.stringify(r.body.error))
    return r.body.data
  }
  async change(command: object, rev?: number) {
    return this.request('/api/hub', { command, revision: rev ?? (await this.read()).revision })
  }
  async staff(office: string, role: 'manager' | 'employee') {
    const code = await db.tx((q) => invite(q, office, role, this.name, now))
    assert.equal((await this.account({ op: 'join', code })).body.error, 'mfa_required')
    assert.equal((await this.mfa()).status, 200)
    assert.equal((await this.account({ op: 'join', code })).status, 200)
    assert.equal((await this.account({ op: 'join', code })).status, 403)
    this.office = office
    return this
  }
}
test('RSS fallback parses news XML safely and preserves publisher metadata',async()=>{
 const date=new Date().toUTCString()
 const rss=await searchGoogleNews('public AI',7,async(input,init)=>{
  assert.equal(new URL(String(input)).hostname,'news.google.com')
  assert.equal(init?.redirect,'error')
  return new Response(`<rss version="2.0"><channel><item><title>Public AI &amp; business</title><link>https://news.google.com/rss/articles/fixture</link><pubDate>${date}</pubDate><source url="https://example.com">Fixture News</source></item><item><title>Unsafe</title><link>javascript:alert(1)</link><pubDate>${date}</pubDate></item></channel></rss>`)
 })
 assert.equal(rss.length,1);assert.equal(rss[0].title,'Public AI & business');assert.equal(rss[0].provider,'Google News RSS');assert.equal(rss[0].domain,'example.com')
 await assert.rejects(()=>searchGoogleNews('public AI',7,async()=>new Response('<!DOCTYPE rss><rss/>')),/market_provider_invalid_response/)
})
test('market discovery uses fixed public endpoint, signed source receipts and staff-only tenant knowledge',async()=>{
 const manager=await (await new Client().register('market-manager')).staff('clip','manager')
 const other=await (await new Client().register('market-other')).staff('tire','manager')
 let providerCalls=0
 const provider:typeof fetch=async(input,init)=>{
  providerCalls++
  const url=new URL(String(input))
  if(url.hostname==='news.google.com')return new Response('Unreachable',{status:503})
  assert.equal(url.hostname,'api.gdeltproject.org')
  assert.equal(url.searchParams.get('query'),'public salon automation')
  assert.equal(init?.redirect,'error')
  return Response.json({articles:[
   {title:'Fixture public salon story',url:'https://example.com/story',seendate:'20261221T120000Z',language:'English'},
   {title:'duplicate',url:'https://example.com/story#fragment'},
   {title:'unsafe link',url:'javascript:alert(1)'}
  ]})
 }
 const api=market(db,vault(Buffer.from(opts.key!,'hex')),provider)
 const cookie=manager.cookie.slice('nexusLocal='.length)
 await assert.rejects(()=>api(cookie,manager.uid,'clip',now,{op:'search',query:'public salon automation',days:30,confirmPublic:false}),/invalid/)
 assert.equal(providerCalls,0)
 const offline=market(db,vault(Buffer.from(opts.key!,'hex')),async()=>new Response('Offline',{status:503}))
 await assert.rejects(()=>offline(cookie,manager.uid,'clip',now,{op:'search',query:'public salon automation',days:30,confirmPublic:true}),/market_search_unavailable/)
 const found=await api(cookie,manager.uid,'clip',now,{op:'search',query:'public salon automation',days:30,confirmPublic:true})
 assert.ok('articles' in found)
 assert.equal(found.articles!.length,1)
 const receipt=found.articles![0].receipt
 await assert.rejects(()=>api(other.cookie.slice('nexusLocal='.length),other.uid,'tire',now,{op:'save',receipt,confirmSource:true}),/market_receipt/)
 const saved=await api(cookie,manager.uid,'clip',now,{op:'save',receipt,excerpt:'Fixture manager reviewed note',confirmSource:true})
 assert.ok('id' in saved)
 const manual=await api(cookie,manager.uid,'clip',now,{op:'manual',title:'Reviewed industry note',url:'https://example.com/reviewed',excerpt:'Manager reviewed public research notes',confirmSource:true})
 assert.ok('id' in manual)
 await assert.rejects(()=>api(cookie,manager.uid,'clip',now,{op:'manual',title:'Invalid source',url:'http://example.com',excerpt:'Public source notes',confirmSource:true}),/invalid_public_https_url/)
 const again=await api(cookie,manager.uid,'clip',now,{op:'save',receipt,confirmSource:true})
 assert.ok('alreadySaved' in again&&again.alreadySaved)
 await db.tx(async q=>{
  await scope(q,manager.uid,'clip')
  const [record]=await q('SELECT payload,audience FROM knowledge WHERE id=$1',[saved.id])
  assert.equal(record.audience,'staff')
  assert.match(vault(Buffer.from(opts.key!,'hex')).open('knowledge:'+saved.id,record.payload),/https:\/\/example.com\/story/)
 })
 await assert.rejects(()=>api(cookie,manager.uid,'clip',now+900001,{op:'save',receipt,confirmSource:true}),/market_receipt|signin/)
 assert.equal((await new Client().request('/api/market',{op:'search',query:'public salon automation',days:30,confirmPublic:true})).status,401)
})
