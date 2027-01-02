import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import worker from './worker.mjs'
import {newStudy,restoreStudy} from '../../../philosophy/study.mjs'
import {quiz} from '../../../philosophy/submission.mjs'

const origin='https://sryimnoob.com'
function sheet(){
  return {id:crypto.randomUUID(),quiz,consent:true,answers:Array(36).fill(2),
    seconds:Array(36).fill(null),edits:Array(36).fill(0),first:null,
    rating:null,highlight:null,unclear:[]}
}
function request(data,method='POST',site=origin){
  return new Request('https://example.org/v1/responses',{method,
    headers:{Origin:site,'Content-Type':'application/json'},
    body:data===null?undefined:JSON.stringify(data)})
}
function fixture(){
  const db=new DatabaseSync(':memory:')
  db.exec(readFileSync(new URL('./migrations/0001_responses.sql',import.meta.url),'utf8'))
  function wrap(stmt,args=[]){
    return {bind(...vals){return wrap(stmt,vals)},run(){return {success:true,meta:stmt.run(...args)}}}
  }
  const env={SUBMITS:{limit:async()=>({success:true})},DB:{prepare(sql){return wrap(db.prepare(sql))}}}
  return {db,env,count:()=>db.prepare('select count(*) n from responses').get().n}
}

test('no reads, explicit consent and a strict bounded schema',async()=>{
  const {db,env,count}=fixture()
  const send=req=>worker.fetch(req,env).then(r=>r.status)
  assert.equal(await send(request(null,'OPTIONS')),204)
  assert.equal(await send(request(null,'GET')),405)
  assert.equal(await send(request(sheet(),'POST','https://example.org')),403)
  for(const change of [{consent:false},{id:'abc'},{quiz:'old'},{ip:'unexpected'},
    {answers:[]},{answers:Array(36).fill(null)},{answers:Array(36).fill(4)},
    {edits:Array(36).fill(-1)},{seconds:Array(36).fill(601)},{rating:0},{unclear:[2,2]},
    {first:1},{highlight:'x'.repeat(5000)}]){
    assert.equal(await send(request({...sheet(),...change})),400)
  }
  env.SUBMITS.limit=async()=>({success:false})
  assert.equal(await send(request(sheet())),429)
  assert.equal(count(),0)
  db.close()
})

test('one D1 row per run, no change on retry, automatic 90-day expiry',async()=>{
  const {db,env,count}=fixture()
  const form=sheet()
  form.answers[12]=3
  form.answers[1]=null
  const added=await worker.fetch(request(form),env)
  assert.equal(added.status,201)
  assert.equal(added.headers.get('Access-Control-Allow-Origin'),origin)
  assert.equal(await added.text(),'')
  assert.equal((await worker.fetch(request({...form,rating:2}),env)).status,204)
  assert.equal(count(),1)
  const saved=JSON.parse(db.prepare('select payload from responses').get().payload)
  const {id,...rest}=form
  assert.deepEqual(saved,rest)
  db.exec("update responses set received_day=date('now','-90 days')")
  await worker.fetch(request(sheet()),env)
  await worker.scheduled({},env)
  assert.equal(count(),1)
  assert.notEqual(db.prepare('select submission_id from responses').get().submission_id,id)
  db.close()
})
test('normal saves never opt in, new attempts have separate IDs',()=>{
  assert.equal(restoreStudy(undefined),null)
  const a=newStudy(),b=newStudy()
  assert.equal(restoreStudy({...a,quiz:'old'}),null)
  assert.equal(restoreStudy(JSON.parse(JSON.stringify(a))).id,a.id)
  assert.notEqual(a.id,b.id)
})
