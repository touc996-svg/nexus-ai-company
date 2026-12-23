import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'
import { config } from '../backend/config.ts'
import { authenticator } from '../backend/security.ts'

process.env.NODE_ENV = 'test'
const { application } = await import('../server.ts')
const port = process.env.QA_PORT || '31958'
const opts = config({NODE_ENV:'test',PORT:port,NEXUS_DATA:':memory:',NEXUS_KEY:randomBytes(32).toString('hex')})
const app = await application(opts)
app.server.listen(opts.port, '127.0.0.1')
await once(app.server,'listening')
let browser
const sizes = [{width:1440,height:900},{width:768,height:1024},{width:390,height:844}]
const evidence = process.env.QA_SCREENSHOTS
if(evidence)await mkdir(evidence,{recursive:true})
async function check(page,name,selector){
  await page.locator(selector).first().waitFor({state:'visible'})
  for(const viewport of sizes){
    await page.setViewportSize(viewport)
    await page.waitForTimeout(125)
    const actual = await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth}))
    assert.ok(actual.scroll<=actual.width+1, name+' overflow '+JSON.stringify(actual))
    if(evidence)await page.screenshot({path:evidence+'/'+name+'-'+viewport.width+'.png',animations:'disabled',fullPage:false})
  }
  await page.setViewportSize(sizes[0])
  console.log(name+': verified desktop, tablet, mobile')
}
try{
  browser=await chromium.launch({headless:true, ...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{})})
  const publicContext=await browser.newContext({viewport:sizes[0]})
  const publicPage=await publicContext.newPage()
  await publicPage.goto(opts.origin)
  await check(publicPage,'public','.nx-public .nx-hero')
  assert.match(await publicPage.locator('h1').innerText(),/Infinite Intelligence/)
  await publicPage.getByRole('button',{name:'Sign in ↗',exact:true}).click()
  await check(publicPage,'authentication','.authScreen')
  await publicContext.close()

  async function register(name,mfa){
    const context=await browser.newContext({viewport:sizes[0]})
    const login='qa-'+name.toLowerCase()
    let uid=0
    async function api(path,input,office=''){
      const response=await context.request.fetch(opts.origin+path,{method:input?'POST':'GET',headers:{'x-nexus':'hub','origin':opts.origin,'x-nexus-account':String(uid),'x-nexus-office':office},...(input?{data:input}:{})})
      const data=await response.json()
      assert.equal(response.status(),200,path+': '+JSON.stringify(data.error))
      return data
    }
    await api('/api/account',{op:'register',login,name:'QA '+name,password:randomBytes(24).toString('hex')})
    uid=(await api('/api/session')).user.id
    if(mfa){
      const setup=await api('/api/account',{op:'setup'})
      await api('/api/account',{op:'verify',code:authenticator(login,setup.secret).generate()})
    }
    return {context,api,login,uid}
  }
  const customer=await register('Customer',false)
  const cp=await customer.context.newPage()
  await cp.goto(opts.origin)
  await cp.getByRole('button',{name:/My account/}).click()
  await check(cp,'personal','.nx-personal-command')
  assert.match(await cp.locator('.nx-personal-command').innerText(),/Your day, connected/)
  assert.equal(await cp.getByRole('button',{name:'Mission Control',exact:true}).count(),0)
  await cp.locator('.nx-personal-actions button').first().click()
  await cp.getByRole('heading',{name:/Find services/}).first().waitFor()
  await cp.getByRole('navigation',{name:'Workspace navigation'}).getByRole('button',{name:'Overview'}).click()
  await cp.locator('.nx-personal-primary').click()
  await cp.getByText('Ask Nexus',{exact:true}).last().waitFor()
  await customer.context.close()

  const manager=await register('Manager',true)
  const company=await manager.api('/api/platform',{op:'business',business:{name:'QA Operations Studio',area:'New York',sector:'tech',private:false,services:[['Systems review','Systems review']],hours:[9,10]}})
  const employee=await register('Employee',true)
  const invitation=await manager.api('/api/account',{op:'invite',office:company.id,login:employee.login,role:'employee'},company.id)
  await employee.api('/api/account',{op:'join',code:invitation.code})

  const ep=await employee.context.newPage()
  await ep.goto(opts.origin)
  await ep.getByRole('button',{name:/My account/}).click()
  await ep.locator('button.switcher').click()
  await ep.getByRole('button',{name:/QA Operations Studio/}).click()
  await check(ep,'employee','.nx-personal-command')
  assert.match(await ep.locator('.nx-personal-command').innerText(),/Your work, in focus/)
  assert.equal(await ep.getByRole('button',{name:'Mission Control',exact:true}).count(),0)
  await ep.locator('.nx-personal-primary').click()
  await ep.getByRole('heading',{name:/Work queue/}).first().waitFor()
  await employee.context.close()

  const mp=await manager.context.newPage()
  await mp.goto(opts.origin)
  await mp.getByRole('button',{name:'For businesses',exact:true}).first().click()
  await check(mp,'manager','.ncc-main')
  await mp.getByRole('button',{name:'Knowledge Graph',exact:true}).click()
  await mp.getByRole('heading',{name:/Knowledge graph explorer/i}).waitFor()
  await manager.context.close()
}finally{
  await browser?.close()
  await app.close()
}
