import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {profile,points,types,axes} from '../../philosophy/types.mjs'
import {portrait} from '../../philosophy/art.mjs'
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
test('the 50 reruns address only eight scenarios and preserve the original missing answers',()=>{
  const original=data('baseline.json'),change=data('second.json')
  assert.equal(original.sample.length,50)
  assert.equal(Object.keys(change).length,8)
  const scores={P:2,p:1,n:-1,N:-2,0:0,A:1,B:1,C:-1,D:-1,'.':null}
  let paired=0,clash=0
  for(let i=0;i<50;i++){
    const picks=qs.map(q=>{
      const originalChar=original.axes[q.dim].sim[q.side==='B'?0:1][i]
      const ch=change[q.id]?.responses[i]??originalChar
      assert.equal(ch==='.',originalChar==='.')
      if(ch==='.')return null
      return q.id===13?'ABCD'.indexOf(ch):2-q.sign*scores[ch]
    })
    const p=profile(qs,picks)
    for(const r of p.rows){
      if(!r.full||!original.sample[i].notes[original.axes[r.dim].key])continue
      paired++
      if(r.status==='反向')clash++
    }
  }
  assert.deepEqual([paired,clash],[330,7])
})
