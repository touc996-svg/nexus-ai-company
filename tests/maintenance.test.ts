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
