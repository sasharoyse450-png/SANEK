import {PGlite} from '@electric-sql/pglite'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const db=new PGlite()
const ids=[1,2,3].map(i=>'00000000-0000-4000-8000-00000000000'+i)
const login=i=>db.exec("set app.uid='"+ids[i]+"'")
await db.exec("create role anon; create role authenticated; create schema auth; grant usage on schema auth to authenticated; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$ select current_setting('app.uid')::uuid $$; create publication supabase_realtime;")
await db.exec(readFileSync('schema.sql','utf8'))
for(const id of ids)await db.query('insert into auth.users values($1)',[id])
await db.exec('set role authenticated')
for(const [i,id] of ids.entries()){
 await login(i)
 await db.query("insert into profiles values($1,$2,'test')",[id,'user'+i])
}
await login(0)
const open=async i=>(await db.query('select open_chat(array[$1::uuid],null) id',[ids[i]])).rows[0].id
const room=await open(1)
const send=()=>db.query("insert into messages(room,body) values($1,'hello')",[room])
await send()
await login(1)
assert.equal(await open(0),room)
assert.equal((await db.query('select * from messages')).rows.length,1)
await db.exec('delete from messages')
assert.equal((await db.query('select * from messages')).rows.length,1)
await login(2)
assert.equal((await db.query('select * from messages')).rows.length,0)
await assert.rejects(send,/row-level security/)
await db.close()
console.log('RLS OK')
