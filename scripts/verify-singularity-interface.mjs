import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {once} from 'node:events'
import {mkdir} from 'node:fs/promises'
import {chromium} from 'playwright'
import {config} from '../backend/config.ts'
process.env.NODE_ENV='test'
const {application}=await import('../server.ts')
const settings=config({NODE_ENV:'test',PORT:'31957',NEXUS_DATA:':memory:',NEXUS_KEY:randomBytes(32).toString('hex'),NEXUS_WORKERS:'off'})
const app=await application(settings)
let browser
try {
 app.server.listen(settings.port,'127.0.0.1')
 await once(app.server,'listening')
 browser=await chromium.launch({headless:true,...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{})})
 const context=await browser.newContext({viewport:{width:1440,height:900}})
 const password=randomBytes(24).toString('hex')
 let uid=0
 async function api(path,body,office=''){
  const res=await context.request.fetch(settings.origin+path,{method:body?'POST':'GET',headers:{'x-nexus':'hub',origin:settings.origin,'x-nexus-account':String(uid),'x-nexus-office':office},...(body?{data:body}:{})})
  const data=await res.json();assert.equal(res.status(),200,path+': '+JSON.stringify(data.error));return data
 }
 await api('/api/account',{op:'register',login:'singularity-ui-fixture',name:'QA Manager',password})
 uid=(await api('/api/session')).user.id
 await api('/api/account',{op:'stepUp',password})
 const company=await api('/api/platform',{op:'business',business:{name:'QA Intelligence Studio',area:'New York',sector:'tech',private:false,services:[['Systems review','Systems review']],hours:[9,10]}})
 const office=company.id
 const brand=await api('/api/omega',{op:'create',name:'QA brand',document:{kind:'brand',input:{displayName:'QA Intelligence',accent:'violet'}}},office)
 await api('/api/omega',{op:'review',id:brand.id},office);await api('/api/omega',{op:'publish',id:brand.id},office)
 const page=await context.newPage()
 await page.goto(settings.origin)
 await page.getByRole('button',{name:'For businesses',exact:true}).first().click()
 await page.getByRole('button',{name:'OMEGA Intelligence',exact:true}).click()
 await page.getByRole('heading',{name:'QA Intelligence',exact:true}).waitFor()
 const center=page.locator('.singularity-center')
 await center.getByRole('heading',{name:'Singularity Intelligence & Evidence'}).waitFor()
 assert.equal(await center.locator('.singularity-center-grid button').count(),26)
 await center.getByLabel('Find center').fill('Financial')
 assert.equal(await center.locator('.singularity-center-grid button').count(),2)
 await center.getByRole('button',{name:/Financial Intelligence Center/}).click()
 assert.match(await center.locator('.singularity-active').innerText(),/Financial Intelligence Center/)
 await center.getByLabel('Limit tools to selected center').uncheck()
 await center.getByLabel('Analysis tool').selectOption('nearest_facility')
 await center.getByRole('button',{name:'Compute & record'}).click()
 await center.getByRole('status').filter({hasText:'Recorded.'}).waitFor()
 assert.match(await center.getByLabel('Analysis result').innerText(),/nearest_facility/)
 for(const viewport of [{width:1440,height:900},{width:768,height:1024},{width:390,height:844}]){
  await page.setViewportSize(viewport);await page.waitForTimeout(150)
  const bounds=await center.evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth,viewport:innerWidth,document:document.documentElement.scrollWidth}))
  assert.ok(bounds.scroll<=bounds.width+2,JSON.stringify(bounds))
  assert.ok(bounds.document<=bounds.viewport+2,JSON.stringify(bounds))
  if(process.env.QA_SCREENSHOTS){await mkdir(process.env.QA_SCREENSHOTS,{recursive:true});await page.screenshot({path:process.env.QA_SCREENSHOTS+'/singularity-'+viewport.width+'.png'})}
  console.log('Verified real OMEGA interface, '+viewport.width+'px')
 }
 await page.setViewportSize({width:1440,height:900})
 await page.getByRole('button',{name:'NEXUS Ω LIVE',exact:true}).click()
 const live=page.locator('.omega-live-grid')
 await live.waitFor()
 for(const selector of ['.omega-live-stage','.omega-live-conversation','.omega-live-inspector'])assert.equal(await live.locator(selector).isVisible(),true)
 for(const viewport of [{width:1440,height:900},{width:768,height:1024},{width:390,height:844}]){
  await page.setViewportSize(viewport)
  const bounds=await live.evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth,viewport:innerWidth,document:document.documentElement.scrollWidth}))
  // Visibility alone would pass if a legacy fixed sidebar covered the inspector.
  const panels=await live.evaluate(el=>{
   const container=el.getBoundingClientRect()
   return [...el.children].map(child=>{const rect=child.getBoundingClientRect();return {name:child.className,position:getComputedStyle(child).position,left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom,containerLeft:container.left,containerRight:container.right,containerTop:container.top,containerBottom:container.bottom}})
  })
  for(const panel of panels){
   assert.notEqual(panel.position,'fixed',JSON.stringify(panel))
   assert.ok(panel.left>=panel.containerLeft-2&&panel.right<=panel.containerRight+2&&panel.top>=panel.containerTop-2&&panel.bottom<=panel.containerBottom+2,JSON.stringify(panel))
  }
  for(let i=0;i<panels.length;i++)for(let j=i+1;j<panels.length;j++){
   const a=panels[i],b=panels[j];assert.ok(a.right<=b.left+2||b.right<=a.left+2||a.bottom<=b.top+2||b.bottom<=a.top+2,JSON.stringify([a,b]))
  }
  assert.ok(bounds.scroll<=bounds.width+2,JSON.stringify(bounds))
  assert.ok(bounds.document<=bounds.viewport+2,JSON.stringify(bounds))
  if(process.env.QA_SCREENSHOTS)await page.screenshot({path:process.env.QA_SCREENSHOTS+'/live-center-'+viewport.width+'.png'})
  console.log('Verified Live Center layout (no microphone), '+viewport.width+'px')
 }
}finally{await browser?.close();await app.close()}
