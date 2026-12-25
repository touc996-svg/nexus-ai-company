import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {PGlite} from '@electric-sql/pglite'
import {vault} from '../backend/security.ts'
import {rotateRecords} from '../backend/maintenance.ts'
test('maintenance rotates protected records atomically and rolls back a mismatched key',async()=>{
 const db=new PGlite(),old=vault(randomBytes(32)),next=vault(randomBytes(32))
 try{
 await db.exec(readFileSync('schema.sql','utf8'));await db.exec(readFileSync('migrations/002_platform.sql','utf8'))
 await db.query('INSERT INTO key_check VALUES(true,$1)',[old.seal('config','nexus')])
 await db.query("INSERT INTO people(login,display_box,oidc_id) VALUES('rotation',$1,'rotation')",[old.seal('name:rotation','Fixture person')])
 await db.query("INSERT INTO contacts(uid,channel,payload,address_hash) VALUES(1,'email',$1,'fixture')",[old.seal('contact:1:email','fixture@example.invalid')])
 await assert.rejects(db.transaction(tx=>rotateRecords(async(s,a)=>(await tx.query<any>(s,a)).rows,next,old)))
 const count=await db.transaction(tx=>rotateRecords(async(s,a)=>(await tx.query<any>(s,a)).rows,old,next));assert.equal(count,2)
 const {rows:[p]}=await db.query<any>('SELECT display_box FROM people')
 assert.equal(next.open('name:rotation',p.display_box),'Fixture person')
 assert.throws(()=>old.open('name:rotation',p.display_box))
 assert.equal(next.open('contact:1:email',(await db.query<any>('SELECT payload FROM contacts')).rows[0].payload),'fixture@example.invalid')
 }finally{await db.close()}
})

test('maintenance rotates MCP credential and approval ciphertext',async()=>{
 const db=new PGlite(),old=vault(randomBytes(32)),next=vault(randomBytes(32))
 try{
 await db.exec(readFileSync('schema.sql','utf8'));await db.exec(readFileSync('migrations/002_platform.sql','utf8'));await db.exec(readFileSync('migrations/022_mcp.sql','utf8'))
 await db.query("INSERT INTO organizations(id) VALUES('mcp-test') ON CONFLICT DO NOTHING")
 await db.query('INSERT INTO key_check VALUES(true,$1)',[old.seal('config','nexus')])
 await db.query("INSERT INTO people(login,display_box,oidc_id) VALUES('mcp-rotation',$1,'mcp-rotation')",[old.seal('name:mcp-rotation','Fixture')])
 const server='00000000-0000-4000-8000-000000000001',tool='00000000-0000-4000-8000-000000000002',approval='00000000-0000-4000-8000-000000000003'
 await db.query("INSERT INTO nexus_mcp_servers(id,office,name,transport,endpoint,credentials_box,created_by,created_at,updated_at) VALUES($1,'mcp-test','Fixture','streamable-http','https://fixture.invalid',$2,1,1,1)",[server,old.seal('mcp-credentials:mcp-test:'+server,'fixture')])
 await db.query("INSERT INTO nexus_mcp_tools(id,office,server_id,name,input_schema,updated_at) VALUES($1,'mcp-test',$2,'fixture','{}',1)",[tool,server])
 await db.query("INSERT INTO nexus_mcp_approvals(id,office,tool_id,arguments_box,status,requested_by,created_at) VALUES($1,'mcp-test',$2,$3,'pending',1,1)",[approval,tool,old.seal('mcp-approval:mcp-test:'+approval,{confirm:true})])
 assert.equal(await db.transaction(tx=>rotateRecords(async(s,a)=>(await tx.query<any>(s,a)).rows,old,next)),3)
 const {rows:[s]}=await db.query<any>('SELECT credentials_box FROM nexus_mcp_servers')
 const {rows:[a]}=await db.query<any>('SELECT arguments_box FROM nexus_mcp_approvals')
 assert.equal(next.open('mcp-credentials:mcp-test:'+server,s.credentials_box),'fixture')
 assert.deepEqual(next.open('mcp-approval:mcp-test:'+approval,a.arguments_box),{confirm:true})
 }finally{await db.close()}
})
