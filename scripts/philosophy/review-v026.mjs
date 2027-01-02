// Local diagnostics for the v0.2.6 review. No network, credentials or live responses.
// Print observations instead of asserting that the reviewed bugs must persist.
import {readFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {replay} from './portraits.mjs'
import {profile,types} from '../../philosophy/types.mjs'
import {fineMatch} from '../../philosophy/match.mjs'
import {crowdPanel} from '../../philosophy/crowd.mjs'
import {quiz} from '../../philosophy/submission.mjs'
import worker from './collector/worker.mjs'

const qs=JSON.parse(readFileSync(new URL('../../philosophy/questions.json',import.meta.url)))
const sample=replay([3,26])
const pairs=[]
for(const [i,a] of sample.entries()){
  for(const b of sample.slice(0,i)){
    const {core,mine,theirs}=fineMatch(qs,a.answers,b.answers)
    const cancelled=mine.core.some(x=>{
      const y=theirs.rows[x.dim]
      return y.full&&[x.B,x.A,y.B,y.A].every(v=>v!==0)&&(!x.score||!y.score)
    })
    const shown=core.gaps.slice(0,2)
    const samePoles=shown.length>0&&shown.every(g=>g.row.score*g.other.score>0)
    pairs.push({pair:a.name+' × '+b.name,used:core.used,score:core.score,cancelled,samePoles})
  }
}
console.log('模拟角色两两对照',{
  pairs:pairs.length,noOverlap:pairs.filter(p=>!p.used).length,
  oneToFour:pairs.filter(p=>p.used>0&&p.used<5).length,
  cancelled:pairs.filter(p=>p.cancelled).length,
  samePoles:pairs.filter(p=>p.samePoles).length
})
console.table(pairs.filter(p=>p.score===100))

// The same five anchor traits, and opposite votes on each remaining core question.
const anchor=Object.fromEntries(types[0].pattern.map(t=>[t.replace('-',''),t.startsWith('-')?-2:2]))
function mirror(direction){
  return qs.map(q=>{
    if(q.dim>=15)return 2
    const v=anchor[q.key]??(q.side==='A'?direction:-direction)
    return q.id===13?(v>0?0:2):2-q.sign*v
  })
}
const {mine,theirs,core}=fineMatch(qs,mirror(1),mirror(-1))
console.log('镜像答卷',{
  leaders:[mine,theirs].map(p=>p.leaders.map(t=>t.name)),
  oppositeVotes:mine.core.flatMap(r=>['B','A'].map(k=>r[k]*theirs.rows[r.dim][k]<0)).filter(Boolean).length,
  neutralVotes:[mine,theirs].flatMap(p=>p.core.flatMap(r=>[r.B,r.A])).filter(v=>v===0).length,
  used:core.used,score:core.score,mid:core.mid
})
const partial=profile(qs,qs.map(q=>q.id===1?0:null))
const panel=crowdPanel(partial)
console.log('单题预览',{pairs:partial.core.length,undefinedLabels:panel.split('undefined').length-1})

const db=new DatabaseSync(':memory:')
db.exec(readFileSync(new URL('./collector/migrations/0001_responses.sql',import.meta.url),'utf8'))
db.exec(readFileSync(new URL('./collector/migrations/0002_daily_counts.sql',import.meta.url),'utf8'))
let queries=0,rows=0
function wrap(stmt,args=[]){
  return {
    bind(...vals){return wrap(stmt,vals)},
    run(){return {success:true,meta:stmt.run(...args)}},
    all(){
      const results=stmt.all(...args)
      queries++
      rows+=results.filter(row=>Object.hasOwn(row,'payload')).length
      return {success:true,results}
    }
  }
}
const env={DB:{prepare:sql=>wrap(db.prepare(sql))},SUBMITS:{limit:async()=>({success:true})}}
function request(data,path=data?'responses':'stats'){
  return worker.fetch(new Request('https://example.test/v1/'+path,{
    method:data?'POST':'GET',headers:{Origin:'https://sryimnoob.com','Content-Type':'application/json'},
    body:JSON.stringify(data)
  }),env)
}
const form={id:crypto.randomUUID(),quiz,consent:true,answers:qs.map(()=>0),
  seconds:qs.map(()=>3),edits:qs.map(()=>0),first:null,rating:null,highlight:null,unclear:[]}
const count=()=>db.prepare('SELECT count(*) n FROM responses').get().n
try{
  const {first,rating,highlight,unclear,...sheet}=form
  const initial=await request(sheet)
  const edits=form.answers.slice()
  edits[14]=4
  const changed=await request({...form,answers:edits,rating:5})
  const stored=db.prepare('SELECT payload FROM responses').get()
  console.log('同一轮补反馈',{initial:initial.status,changed:changed.status,
    beforeQ15:form.answers[14],afterQ15:stored&&JSON.parse(stored.payload).answers[14]})
  db.exec("UPDATE responses SET received_day=date('now','-90 days')")
  await worker.scheduled({},env)
  const expired=count()
  const late=await request({id:form.id,quiz,first,rating:3,highlight,unclear},'feedback')
  console.log('过期后补反馈',{expired,late:late.status,remaining:count()})

  db.exec('DELETE FROM responses')
  const insert=db.prepare('INSERT INTO responses(submission_id,payload) VALUES (?,?)')
  const {id,...base}=form
  for(let i=1;i<=5000;i++){
    insert.run(crypto.randomUUID(),JSON.stringify({...base,answers:sample[i%sample.length].answers}))
    if(![100,500,1000,5000].includes(i))continue
    queries=rows=0
    const stats=await (await request()).json()
    console.log('新增后统计',{sheets:i,eligible:stats.n,queries,answerRows:rows})
    queries=rows=0
    await request()
    console.log('重复统计',{queries,answerRows:rows})
  }
}finally{db.close()}
