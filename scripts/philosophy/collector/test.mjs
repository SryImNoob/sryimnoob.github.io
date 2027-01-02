import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import worker from './worker.mjs'
import {newStudy,restoreStudy,canRate,studyPanel} from '../../../philosophy/study.mjs'
import {quiz,readiness} from '../../../philosophy/submission.mjs'
import {profile} from '../../../philosophy/types.mjs'
import {crowdPanel} from '../../../philosophy/crowd.mjs'
import questions from '../../../philosophy/questions.json' with {type:'json'}

const origin='https://sryimnoob.com'
function sheet(){
  return {id:crypto.randomUUID(),quiz,consent:true,answers:Array(36).fill(2),
    seconds:Array(36).fill(null),edits:Array(36).fill(0)}
}
function feedback(form,change={}){
  return request({id:form.id,quiz,first:true,rating:5,highlight:'type',unclear:[2,3],...change},
    'POST',origin,'/v1/feedback')
}
function request(data,method='POST',site=origin,path='/v1/responses'){
  return new Request('https://example.org'+path,{method,
    headers:{Origin:site,'Content-Type':'application/json'},
    body:data===null||method==='GET'||method==='OPTIONS'?undefined:JSON.stringify(data)})
}
function fixture(){
  const db=new DatabaseSync(':memory:')
  db.exec(readFileSync(new URL('./migrations/0001_responses.sql',import.meta.url),'utf8'))
  db.exec(readFileSync(new URL('./migrations/0002_daily_counts.sql',import.meta.url),'utf8'))
  const reads=[]
  function wrap(stmt,args=[],sql=''){
    return {bind(...vals){return wrap(stmt,vals,sql)},
      run(){return {success:true,meta:stmt.run(...args)}},
      all(){
        const results=stmt.all(...args)
        if(sql.includes('FROM responses WHERE seq>'))reads.push(results.length)
        return {success:true,results}
      }}
  }
  const env={SUBMITS:{limit:async()=>({success:true})},DB:{prepare(sql){return wrap(db.prepare(sql),[],sql)}}}
  return {db,env,reads,count:()=>db.prepare('select count(*) n from responses').get().n}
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

test('preview, skipped, legacy and untyped sheets use the same eligibility on both sides',async()=>{
  const {db,env,count}=fixture()
  for(const [dims,seen,expected] of [[0,true,422],[9,true,422],[10,false,422],[10,true,201],[15,true,201]]){
    const form=sheet()
    form.answers=questions.map(q=>{
      if(q.dim>=dims&&q.id!==1)return null
      // The travel question has no neutral option. Cancel it with the belief vote.
      return q.key==='M6'&&q.side==='B'?2-q.sign:2
    })
    if(seen)form.seconds.fill(0)
    const scored=profile(questions,form.answers)
    assert.equal(readiness(scored,form.answers,form.seconds).ready,expected===201)
    const panel=crowdPanel(scored)
    assert.doesNotMatch(panel,/undefined|class="kin"/)
    if(dims<10)assert.equal(panel,'')
    assert.equal((await worker.fetch(request(form),env)).status,expected)
  }
  assert.equal(count(),2)
  db.close()
})

test('opening the preview does not silently skip a timed but unanswered question',()=>{
  const form=sheet()
  form.answers[0]=null
  form.seconds[0]=0
  const scored=profile(questions,form.answers)
  assert.equal(readiness(scored,form.answers,form.seconds,[]).next,0)
  assert.equal(readiness(scored,form.answers,form.seconds,[0]).ready,true)
  assert.equal(readiness(scored,form.answers,form.seconds,[1]).ready,false)
})

test('retry and feedback keep the original answers, timing, edits, date and first feedback',async()=>{
  const {db,env,count}=fixture()
  const form=sheet()
  form.answers[12]=3
  form.edits[0]=2
  form.seconds[0]=8
  const send=req=>worker.fetch(req,env).then(r=>r.status)
  assert.equal(await send(request(null,'OPTIONS',origin,'/v1/feedback')),204)
  assert.equal(await send(request(null,'GET',origin,'/v1/feedback')),405)
  assert.equal(await send(request(form)),201)
  db.exec("UPDATE responses SET received_day=date('now','-30 days')")
  const stored=()=>db.prepare('SELECT payload,received_day FROM responses').get()
  const day=stored().received_day
  for(const change of [{quiz:'old'},{rating:0},{rating:6},{first:1},{unclear:[1,1]},
    {unclear:[37]},{highlight:'unknown'},{answers:form.answers},{edits:form.edits},{seconds:form.seconds}]){
    assert.equal(await send(feedback(form,change)),400)
  }
  assert.equal(await send(feedback(form)),204)
  assert.equal(await send(feedback(form,{rating:2})),409)
  assert.equal(await send(request({...form,edits:Array(36).fill(0)})),204)
  assert.equal(await send(request({...form,answers:Array(36).fill(1)})),409)
  const {id,...rest}=form
  assert.equal(count(),1)
  assert.equal(stored().received_day,day)
  assert.deepEqual(JSON.parse(stored().payload),{...rest,first:true,rating:5,highlight:'type',unclear:[2,3]})
  db.close()
})

test('feedback cannot create a sheet before submission, at 90 days or after purge',async()=>{
  const {db,env,count}=fixture()
  const form=sheet()
  const send=req=>worker.fetch(req,env).then(r=>r.status)
  assert.equal(await send(feedback(form)),410)
  assert.equal(await send(request(form)),201)
  db.exec("UPDATE responses SET received_day=date('now','-90 days')")
  assert.equal(await send(feedback(form)),410)
  const stats=()=>worker.fetch(request(null,'GET',origin,'/v1/stats'),env).then(r=>r.json())
  assert.equal((await stats()).n,0)
  await worker.scheduled({},env)
  assert.equal(count(),0)
  assert.equal(await send(feedback(form)),410)
  for(const rating of [null,2]){
    const old={...form,rating,first:null,highlight:null,unclear:[]}
    assert.equal(await send(request(old)),400)
  }
  assert.equal(count(),0)
  db.close()
})

test('only the submitted choices can be rated, including edits with unchanged personality',()=>{
  const answers=questions.map(()=>0)
  const study={...newStudy(),finished:true,sent:true,kept:{answers}}
  const changed=answers.slice()
  changed[0]=4
  assert.deepEqual(profile(questions,answers).leaders,profile(questions,changed).leaders)
  assert.ok(canRate(study,answers.slice()))
  assert.match(studyPanel(study,questions,answers),/noteStudy/)
  for(const shown of [changed,answers.map((v,i)=>i===14?4:v)]){
    assert.equal(canRate(study,shown),false)
    assert.doesNotMatch(studyPanel(study,questions,shown),/noteStudy/)
  }
  for(const kept of [undefined,{answers:[]},{answers:Array(36).fill(4)}]){
    const old=restoreStudy({...study,kept})
    assert.equal(canRate(old,answers),false)
    assert.doesNotMatch(studyPanel(old,questions,answers),/noteStudy/)
  }
  assert.equal(canRate({...study,closed:true},answers),false)
  assert.equal(canRate({...study,noted:true},answers),false)
})

test('stats classify only new rows and expire old days without recounting other days',async()=>{
  const {db,env,reads}=fixture()
  const stats=()=>worker.fetch(request(null,'GET',origin,'/v1/stats'),env).then(r=>r.json())
  const form=sheet()
  await worker.fetch(request(form),env)
  db.exec("UPDATE responses SET received_day=date('now','-89 days')")
  assert.equal((await stats()).n,1)
  await worker.fetch(feedback(form),env)
  assert.equal((await stats()).n,1)
  const second=sheet()
  second.answers.fill(0)
  await worker.fetch(request(second),env)
  assert.equal((await stats()).n,2)
  assert.deepEqual(reads,[1,0,1])
  db.exec("UPDATE responses SET received_day=date('now','-90 days') WHERE received_day<date('now')")
  db.exec("UPDATE daily_counts SET day=date('now','-90 days') WHERE day<date('now')")
  await worker.scheduled({},env)
  const after=await stats()
  assert.equal(after.n,1)
  assert.equal(after.counts['快乐个体户'],1)
  assert.equal(db.prepare('SELECT count(*) n FROM daily_counts').get().n,1)
  assert.equal(reads.at(-1),0)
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
