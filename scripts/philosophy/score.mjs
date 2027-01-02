// Read answer data from a private pipe. No HTTP listener or storage.
import {readFileSync} from 'node:fs'
import {profile,points,axes,types} from '../../philosophy/types.mjs'
import {quiz,validSubmission,highlights,readiness} from '../../philosophy/submission.mjs'
import {replay} from './portraits.mjs'

const qs=JSON.parse(readFileSync(new URL('../../philosophy/questions.json',import.meta.url)))
const sample=process.argv.includes('--sample')
// D1 stores the random ID separately. The analyzer doesn't retrieve that column.
const id='00000000-0000-4000-8000-000000000000'
const source=sample?replay([3,26]).map(({answers})=>({
  quiz,answers,consent:true,seconds:qs.map(()=>null),edits:qs.map(()=>0),
  rating:null,first:null,highlight:null,unclear:[]
})):JSON.parse(readFileSync(0,'utf8'))
const rows=source.map(record=>{
  if(!validSubmission({...record,id}))throw Error('Unexpected record schema')
  const {answers}=record
  const scored=profile(qs,answers)
  if(!sample&&!readiness(scored,answers,record.seconds).ready)return null
  const {leaders,ranking}=scored
  return {
    ...record,
    values:qs.map((q,i)=>points(q,answers[i])),
    type:leaders.map(t=>t.name).join(' × ')||'暂不定型',
    margin:leaders.length?ranking[0].total-ranking[1].total:null
  }
}).filter(Boolean)
const keys=axes.map(([name,plus,minus],dim)=>({
  name,plus,minus,
  b:qs.findIndex(q=>q.dim===dim&&q.side==='B'),
  a:qs.findIndex(q=>q.dim===dim&&q.side==='A')
}))
process.stdout.write(JSON.stringify({quiz,qs,keys,rows,excluded:source.length-rows.length,highlights,types:types.map(t=>t.name)}))
