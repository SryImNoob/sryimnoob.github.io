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
function request(data,method='POST',site=origin,path='/v1/responses'){
  return new Request('https://example.org'+path,{method,
    headers:{Origin:site,'Content-Type':'application/json'},
    body:data===null||method==='GET'||method==='OPTIONS'?undefined:JSON.stringify(data)})
}
function fixture(){
  const db=new DatabaseSync(':memory:')
  db.exec(readFileSync(new URL('./migrations/0001_responses.sql',import.meta.url),'utf8'))
  function wrap(stmt,args=[]){
    return {bind(...vals){return wrap(stmt,vals)},
      run(){return {success:true,meta:stmt.run(...args)}},
      all(){return {success:true,results:stmt.all(...args)}}}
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

test('one D1 row per run, later feedback replaces the same row, automatic 90-day expiry',async()=>{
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
  assert.deepEqual(saved,{...rest,rating:2})
  db.exec("update responses set received_day=date('now','-90 days')")
  await worker.fetch(request(sheet()),env)
  await worker.scheduled({},env)
  assert.equal(count(),1)
  assert.notEqual(db.prepare('select submission_id from responses').get().submission_id,id)
  db.close()
})
test('stats expose only quiz totals, never raw sheets',async()=>{
  const {db,env}=fixture()
  assert.equal((await worker.fetch(request(null,'OPTIONS',origin,'/v1/stats'),env)).status,204)
  assert.equal((await worker.fetch(request(null,'POST',origin,'/v1/stats'),env)).status,405)
  assert.equal((await worker.fetch(request(null,'GET','https://example.org','/v1/stats'),env)).status,403)
  const empty=await worker.fetch(request(null,'GET',origin,'/v1/stats'),env)
  assert.equal(empty.status,200)
  assert.equal(empty.headers.get('Access-Control-Allow-Origin'),origin)
  const before=await empty.json()
  assert.equal(before.n,0)
  assert.equal(before.counts['暂不定型'],0)
  const form=sheet()
  form.answers[12]=3
  assert.equal((await worker.fetch(request(form),env)).status,201)
  const after=await (await worker.fetch(request(null,'GET',origin,'/v1/stats'),env)).json()
  assert.equal(after.n,1)
  assert.equal(Object.values(after.counts).reduce((n,v)=>n+v,0),1)
  assert.equal(after.payload,undefined)
  db.close()
})
test('normal saves never opt in, new attempts have separate IDs',()=>{
  assert.equal(restoreStudy(undefined),null)
  const a=newStudy(),b=newStudy()
  assert.equal(restoreStudy({...a,quiz:'old'}),null)
  assert.equal(restoreStudy(JSON.parse(JSON.stringify(a))).id,a.id)
  assert.notEqual(a.id,b.id)
})
