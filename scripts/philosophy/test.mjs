import {test} from 'node:test'
import {replay} from './portraits.mjs'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {profile,points,types,axes} from '../../philosophy/types.mjs'
import {portrait} from '../../philosophy/art.mjs'
import {choice,interpret,note} from '../../philosophy/reading.mjs'
import {prior,priorN,blend,addSheet,emptyCounts,crowdNotes,crowdPanel} from '../../philosophy/crowd.mjs'
import {encodeAnswers,decodeAnswers,fineMatch,typeMatch,sheetMatch,codeHead} from '../../philosophy/match.mjs'
const data=file=>JSON.parse(readFileSync(new URL(file,import.meta.url)))
const qs=data('../../philosophy/questions.json')
const input=t=>qs.map(q=>{
  const token=t.pattern.find(k=>k.replace('-','')===q.key)
  if(q.id===13)return token==='M6'?0:3
  if(!token)return 2
  return q.sign*(token.startsWith('-')?-1:1)>0?0:4
})
test('36 questions with two independent answers per axis',()=>{
  assert.equal(qs.length,36)
  assert.equal(axes.length,18)
  assert.equal(new Set(qs.map(q=>q.text)).size,36)
  assert.equal(new Set(qs.map(q=>q.key)).size,18)
  for(let i=0;i<18;i++){
    const pair=qs.filter(q=>q.dim===i)
    assert.deepEqual(pair.map(q=>q.side).sort(),['A','B'])
    assert.equal(pair[0].key,pair[1].key)
    assert.ok(pair[1].id-pair[0].id>10)
  }
  qs.forEach((q,i)=>{
    assert.equal(q.id,i+1)
    assert.equal(points(q,null),null)
    assert.equal(points(q,undefined),null)
    if(q.id!==13)assert.deepEqual([0,1,2,3,4].map(x=>points(q,x)),q.sign===1?[2,1,0,-1,-2]:[-2,-1,-0,1,2])
  })
})
test('travel votes count the action once, independently of the motivation',()=>{
  assert.deepEqual([0,1,2,3,4].map(x=>points(qs[12],x)),[1,1,-1,-1,null])
  for(const i of [0,2]){
    const a=qs.map(()=>0),b=a.slice()
    a[12]=i;b[12]=i+1
    assert.deepEqual(profile(qs,a),profile(qs,b))
  }
})
test('every type is reachable, with no exploration vote or missing-value bonus',()=>{
  assert.equal(types.length,16)
  assert.equal(new Set(types.map(t=>t.burn)).size,16)
  const keys=new Set(qs.filter(q=>q.dim<15).map(q=>q.key))
  const all=new Set()
  for(const t of types){
    const a=input(t)
    assert.equal(t.pattern.length,5)
    for(const x of t.pattern){
      assert(keys.has(x.replace('-','')))
      all.add(x.replace('-',''))
    }
    assert.equal(profile(qs,a).leaders[0]?.name,t.name)
    assert.equal(profile(qs,a).leaders.length,1)
    assert.match(portrait(t.id),/^<svg/)
    const changed=a.map((x,i)=>qs[i].dim<15?x:4)
    assert.deepEqual(profile(qs,a).ranking,profile(qs,changed).ranking)
  }
  assert.equal(all.size,15)
  for(const ans of [qs.map(()=>null),qs.map(()=>2),qs.map((_,i)=>i>15?null:0)])
    assert.equal(profile(qs,ans).leaders.length,0)
})
test('the third trial changes only scenarios 3 and 26, without filling gaps or changing beliefs',()=>{
  const original=data('baseline.json'),second=data('second.json'),third=data('third.json')
  assert.equal(original.sample.length,50)
  assert.equal(Object.keys(second).length,8)
  assert.deepEqual(Object.keys(third),['3','26'])
  const prior=replay([])
  for(const [n,{current,changes,responses}] of Object.entries(third)){
    const {text,title,options,side}=qs[n-1]
    assert.deepEqual(current,{text,title,options})
    assert.equal(side,'A')
    assert.match(responses,/^[Pp0nN.]{50}$/)
    assert.equal(Object.keys(changes).length,n==='3'?6:17)
  }
  for(const {name,answers} of prior){
    const i=original.sample.findIndex(s=>s.name===name)
    for(const q of qs){
      const ch=original.axes[q.dim].sim[q.side==='B'?0:1][i]
      assert.equal(answers[q.id-1]===null,ch==='.')
    }
  }
  const next=replay([3,26])
  for(const [i,{name,answers}] of next.entries()){
    for(const [j,x] of answers.entries()){
      const before=prior[i].answers[j]
      assert.equal(x===null,before===null)
      assert.equal(x!==before,Boolean(third[j+1]?.changes[name]))
    }
  }
})

test('each trial arm preserves the 50-role cohort, type thresholds and paired counts',()=>{
  const original=data('baseline.json'),prior=replay([])
  for(const [changed,expected,names] of [
    [[],[274,49,7],[]],
    [[3],[276,48,6],['亚当·斯密']],
    [[26],[280,45,5],['柏拉图','密尔','波伏瓦']],
    [[3,26],[282,44,4],['柏拉图','密尔','波伏瓦','亚当·斯密']]
  ]){
    const runs=replay(changed),readings=[],counts=[0,0,0]
    assert.deepEqual(runs.filter((r,i)=>r.type!==prior[i].type).map(r=>r.name),names)
    for(const [i,{answers,result}] of runs.entries()){
      const {burn,evidence}=interpret(result,answers)
      if(result.leaders.length){
        assert.ok(burn&&evidence.length)
        readings.push(burn+evidence.map(e=>e.text).join(''))
      }
      for(const r of result.rows){
        if(!r.full||!original.sample[i].notes[original.axes[r.dim].key])continue
        counts[['同向','含中间项','反向'].indexOf(r.status)]++
      }
    }
    assert.deepEqual(counts,expected)
    assert.equal(readings.length,33)
    assert.equal(new Set(readings).size,33)
  }
})

test('all direction combinations refer to the revised scenes',()=>{
  for(const key of ['M2','L4′']){
    for(const b of [-2,-1,0,1,2])for(const a of [-2,-1,0,1,2]){
      const answers=pair(input(types[3]),key,b,a)
      const r=profile(qs,answers).rows.find(x=>x.key===key)
      assert.doesNotMatch(JSON.stringify(note(r,answers)),/抽签|周一|熟歌|疲惫|电量/)
    }
  }
})

function pair(a,key,B,A){
  for(const [i,q] of qs.entries()){
    if(q.key!==key)continue
    const value=q.side==='B'?B:A
    if(q.id===13&&value!==null)a[i]=value>0?0:3
    else a[i]=value===null?null:2-q.sign*value
  }
  return a
}
const read=a=>interpret(profile(qs,a),a)

test('all 16 portraits react to reversed choices even if the two votes cancel',()=>{
  for(const t of types){
    const a=input(t)
    const key=profile(qs,a).core.find(r=>r.status==='含中间项'&&r.key!=='M6').key
    const left=pair(a.slice(),key,-2,2),right=pair(a.slice(),key,2,-2)
    const x=read(left),y=read(right),base=read(a)
    assert.equal(base.cross.length,0)
    assert.notEqual(base.burn,t.burn)
    assert.equal(base.spot.status,'同向')
    for(const answer of [left,right]){
      const p=profile(qs,answer),before=structuredClone(p)
      const result=interpret(p,answer)
      assert.deepEqual(p,before)
      assert.deepEqual(result,read(answer))
      assert.deepEqual(p.leaders.map(v=>v.name),[t.name])
      assert.equal(p.leaders[0].total,profile(qs,a).leaders[0].total)
      assert.equal(result.spot.key,key)
      assert.equal(result.spot.score,0)
      assert.ok(result.ask)
      assert.ok(result.evidence.some(e=>e.type===t.name&&e.r.status==='同向'))
      assert.notEqual(base.burn,result.burn)
    }
    assert.notEqual(x.burn,y.burn)
    assert.notDeepEqual(x.evidence.map(e=>e.text),y.evidence.map(e=>e.text))
  }
})

test('each of the 80 signed traits has its own matching observation',()=>{
  const seen=new Set()
  for(const t of types){
    const a=input(t),p=profile(qs,a)
    const leader=p.leaders[0]
    for(const term of leader.terms){
      const reading=interpret({...p,leaders:[{...leader,terms:[term]}]},a)
      assert.equal(reading.spot.key,term.r.key)
      const line=reading.evidence[0].text
      assert.ok(line&&!line.includes('undefined'))
      seen.add(line)
    }
  }
  assert.equal(seen.size,80)
})

test('same portrait, different aligned evidence, no invented reversal',()=>{
  const a=input(types[4]),b=pair(a.slice(),'K2',1,1)
  const first=read(a),second=read(b)
  assert.equal(profile(qs,b).leaders[0].id,4)
  assert.equal(second.cross.length,0)
  assert.equal(first.spot.key,'K2')
  assert.equal(second.spot.key,'K1')
  assert.notEqual(first.burn,second.burn)
  assert.notEqual(first.evidence[0].text,second.evidence[0].text)
  assert.match(choice(profile(qs,b).rows[1],'B'),/偏/)
})

test('all complete core pairs have a reading and skips have none',()=>{
  for(const r of profile(qs,[]).rows.slice(0,15)){
    for(const b of [null,-2,-1,0,1,2]){
      const a=input(types[3])
      pair(a,r.key,b,0)
      for(const x of [null,0,1,2,3,4]){
        if(r.key==='M6'&&x===4)continue
        a[r.Aid]=x
        const current=profile(qs,a).rows[r.dim]
        const line=note(current,a)
        if(current.full){
          assert.ok(line.burn&&line.burn.length<=50)
          if(current.status==='反向')assert.ok(line.text&&line.ask)
        }else assert.equal(line,null)
      }
    }
  }
})

test('the donation reason changes the reading without a second vote',()=>{
  for(const b of [-2,0,2]){
    const copies=[0,1,2,3].map(x=>{
      const a=pair(input(types[4]),'M6',b,1)
      a[12]=x
      const p=profile(qs,a),r=p.rows[10]
      return note(r,a).text
    })
    assert.equal(new Set(copies).size,4)
  }
  const a=input(types[14]),b=a.slice()
  b[12]=2
  assert.deepEqual(profile(qs,a),profile(qs,b))
  assert.notEqual(read(a).burn,read(b).burn)
  assert.match(read(b).evidence[0].text,/应该捐/)
  assert.equal(read(b).cross.length,0)
})

test('largest gap wins, with portrait relevance breaking ties and no exploration leakage',()=>{
  const a=pair(pair(input(types[4]),'M2',-2,2),'K2',1,-1)
  assert.equal(read(a).spot.key,'M2')
  pair(a,'K2',2,-2)
  const result=read(a)
  assert.equal(result.spot.key,'K2')
  for(const key of ['K3','E3','M3'])pair(a,key,2,-2)
  assert.deepEqual(read(a),result)
  pair(a,'K2',null,-2)
  assert.equal(read(a).spot.key,'M2')
  assert.ok(read(a).evidence.every(e=>e.r.full&&e.r.key!=='K2'))
  pair(a,'M2',0,2)
  assert.equal(read(a).cross.length,0)
})

test('a tie gives each leader a voice, weak and untyped profiles stay tentative',()=>{
  const tie=[...'323122102033010441200412213114304011'].map(Number)
  const p=profile(qs,tie)
  assert.equal(p.leaders.length,3)
  const voices=read(tie).evidence.filter(e=>e.type)
  assert.deepEqual(voices.map(e=>e.type),p.leaders.map(t=>t.name))
  assert.equal(new Set(voices.map(e=>e.text)).size,3)
  const weak=[...'402230204114230224004430134440343243'].map(Number)
  assert.match(read(weak).evidence[0].text,/两边相当/)
  for(const a of [qs.map(()=>2),qs.map(()=>null)]){
    assert.equal(read(a).burn,undefined)
    assert.deepEqual(read(a).evidence,[])
  }
})

test('two slight votes, two middle votes and skips have different meanings',()=>{
  const a=input(types[3])
  const firm=read(a)
  pair(a,'M2',1,1)
  const mild=read(a)
  assert.notEqual(mild.burn,firm.burn)
  assert.notEqual(note(profile(qs,a).rows[7],a).burn,firm.burn)
  pair(a,'M2',2,2)
  pair(a,'K2',1,1) // retain five nonzero core pairs
  pair(a,'H2',0,0)
  const balanced=read(a)
  assert.ok(balanced.evidence.some(e=>e.r.key==='H2'&&e.text.includes('老周')))
  assert.equal(balanced.cross.length,0)
  pair(a,'H2',null,0)
  assert.ok(read(a).evidence.every(e=>e.r.key!=='H2'))
})

test('crowd prior sums to one and a prototype sheet has neighbors plus an opposite',()=>{
  assert.equal(priorN,300)
  assert.ok(Math.abs(Object.values(prior).reduce((n,v)=>n+v,0)-1)<1e-9)
  assert.ok(Math.abs(blend('宇宙质检员',{n:0,counts:emptyCounts()})-prior['宇宙质检员'])<1e-12)
  const answers=input(types[9])
  const scored=profile(qs,answers)
  assert.equal(scored.leaders[0].name,'快乐个体户')
  const {near,opposite}=crowdNotes(scored)
  assert.equal(near.length,3)
  assert.ok(near.every(t=>t.name!=='快乐个体户'))
  assert.ok(opposite.length>=1)
  assert.ok(opposite.every(t=>t.total<0))
  const counts=addSheet(emptyCounts(),qs,answers)
  assert.equal(counts['快乐个体户'],1)
  const html=crowdPanel(scored)
  assert.match(html,/「唯物房东」/)
  assert.match(html,/灵魂可以自由/)
  assert.match(html,/你这张答卷在「/)
  assert.match(html,/你偏向「/)
})

test('answer codes round-trip and fine match scores a sheet against itself',()=>{
  const answers=input(types[9])
  const code=encodeAnswers(answers)
  assert.equal(code.startsWith(codeHead),true)
  assert.equal(code.length,codeHead.length+36)
  assert.deepEqual(decodeAnswers(code,qs).answers,answers)
  assert.equal(decodeAnswers('PHTI-0.1.0-'+'1'.repeat(36),qs).error.includes('另一版'),true)
  const same=fineMatch(qs,answers,answers)
  assert.equal(same.core.score,100)
  assert.equal(same.core.same+same.core.mid,15)
  assert.equal(same.core.opp,0)
  assert.ok(same.core.same>=5)
  const other=fineMatch(qs,answers,input(types[15]))
  assert.ok(other.core.score<100)
  assert.ok(other.core.opp>0)
})

test('type portraits can miss each other, and a sheet can disagree with the type pair',()=>{
  const judge=types.find(t=>t.name==='法外编外法官')
  const builder=types.find(t=>t.name==='意义包工头')
  assert.equal(typeMatch(judge,builder).clear,'none')
  const close=typeMatch(types.find(t=>t.name==='意义包工头'),types.find(t=>t.name==='理想纵火犯'))
  assert.ok(close.shared.length>0)
  const scored=profile(qs,input(types[9]))
  const fit=sheetMatch(scored,types[9])
  assert.equal(fit.total,fit.max)
  assert.equal(fit.hits,5)
  assert.ok(sheetMatch(scored,types[15]).total<0)
})
