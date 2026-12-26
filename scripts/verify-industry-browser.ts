// Optional real browser acceptance check against an isolated application and synthetic data.
// Usage: NEXUS_TEST_CHROMIUM=/usr/bin/chromium node --import tsx scripts/verify-industry-browser.ts
import {chromium} from 'playwright'
import {randomBytes,randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {config} from '../backend/config.ts'
import {issue} from '../backend/accounts.ts'
import {vault} from '../backend/security.ts'
process.env.NODE_ENV='test'
const {application}=await import('../server.ts')
const key=randomBytes(32)
const settings=config({NODE_ENV:'test',NEXUS_KEY:key.toString('hex'),NEXUS_DATA:':memory:',PORT:'31968',NEXUS_WORKERS:'off'})
const app=await application(settings)
let browser:Awaited<ReturnType<typeof chromium.launch>>|undefined
try{
 await new Promise<void>((resolve,reject)=>{app.server.once('error',reject);app.server.listen(settings.port,'127.0.0.1',resolve)})
 const owner=await app.db.tx(async q=>{
  const login=randomUUID(), [person]=await q("INSERT INTO people(login,display_box,password_hash) VALUES($1,$2,'hash') RETURNING id",[login,vault(key).seal('name:'+login,'Synthetic verification manager')])
  await q("INSERT INTO organizations(id) VALUES('industry-browser')")
  await q("INSERT INTO members(office,uid,role) VALUES('industry-browser',$1,'manager')",[person.id])
  return {id:person.id,cookie:await issue(q,person.id,'',Date.now(),true)}
 })
 const headers={'x-nexus':'hub','x-nexus-account':String(owner.id),'x-nexus-office':'industry-browser','content-type':'application/json',cookie:'nexusLocal='+owner.cookie,origin:settings.origin}
 browser=await chromium.launch({headless:true,executablePath:process.env.NEXUS_TEST_CHROMIUM||undefined,args:['--no-sandbox']})
 const context=await browser.newContext(),page=await context.newPage()
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message))
 for(const [id,name,service] of [['vanterra','VANTERRA FITNESS & SPA','Personal training, 60 minutes'],['aurelis','AURELIS DENTAL GROUP','Routine examination'],['velmont','VELMONT GRAND HOTEL','Presidential Suite']]){
  const r=await fetch(settings.origin+'/api/industry',{method:'POST',headers,body:JSON.stringify({op:'provision',template:id,confirmSynthetic:true})})
  assert.equal(r.status,200);const {office}=await r.json() as {office:string}
  for(const width of [1440,768,390]){
   await page.setViewportSize({width,height:900})
   await page.goto(settings.origin+'/business-site?office='+office)
   await page.getByRole('heading',{name,exact:true}).waitFor()
   assert.equal(await page.getByRole('heading',{name:'Services & pricing'}).count(),1)
   assert.equal(await page.getByRole('heading',{name:'Fictional careers'}).count(),1)
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true, name+' overflow at '+width)
   await page.getByRole('textbox',{name:'Search catalog'}).fill(service)
   assert.equal(await page.getByRole('heading',{name:service,exact:true}).count(),1)
   await page.getByRole('textbox',{name:'Search catalog'}).fill('no such offering exists')
   assert.equal(await page.getByRole('heading',{name:service,exact:true}).count(),0)
   console.log(name+' '+width+'px: actual API-backed page, responsive layout and search passed')
  }
 }
 assert.deepEqual(errors,[])
}finally{await browser?.close();await app.close()}
