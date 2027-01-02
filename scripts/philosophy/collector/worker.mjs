import {validResponse,validFeedback,readiness,quiz} from '../../../philosophy/submission.mjs'
import {emptyCounts,addSheet} from '../../../philosophy/crowd.mjs'
import {profile} from '../../../philosophy/types.mjs'
import questions from '../../../philosophy/questions.json' with {type:'json'}

const origin='https://sryimnoob.com'
const headers={
  'Access-Control-Allow-Origin':origin,
  'Access-Control-Allow-Methods':'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers':'Content-Type',
  'Access-Control-Max-Age':'600',
  'Cache-Control':'no-store',
  'Vary':'Origin'
}
const reply=(status,extra={})=>new Response(null,{status,headers:{...headers,...extra}})
const maxBytes=4096

// Check the streamed size too. Do not log bodies, request headers or database errors.
async function read(request){
  if(!request.body||Number(request.headers.get('Content-Length'))>maxBytes)return null
  const bytes=new Uint8Array(maxBytes)
  let size=0
  for await(const chunk of request.body){
    if(size+chunk.length>maxBytes)return null
    bytes.set(chunk,size)
    size+=chunk.length
  }
  return JSON.parse(new TextDecoder().decode(bytes.subarray(0,size)))
}

// An answer never changes after insertion. Only the first reader of a new suffix
// needs to classify it. UTC buckets expire on the same boundary as their sheets.
const alive="received_day > date('now','-90 days')"
async function stats(env){
  const {results}=await env.DB.prepare(
    "SELECT day,through_seq,n,counts FROM daily_counts WHERE quiz=? AND day>date('now','-90 days')"
  ).bind(quiz).all()
  const days=new Map()
  let cursor=0
  for(const row of results){
    days.set(row.day,{...row,counts:JSON.parse(row.counts)})
    cursor=Math.max(cursor,row.through_seq)
  }
  const dirty=new Set()
  for(;;){
    const page=await env.DB.prepare(
      'SELECT seq,received_day,payload FROM responses WHERE seq>? AND '+alive+' ORDER BY seq LIMIT 500'
    ).bind(cursor).all()
    for(const row of page.results){
      cursor=row.seq
      const day=row.received_day
      if(!days.has(day))days.set(day,{n:0,counts:emptyCounts()})
      const bucket=days.get(day)
      bucket.through_seq=cursor
      dirty.add(day)
      const data=JSON.parse(row.payload)
      if(data.quiz!==quiz||data.consent!==true)continue
      const scored=profile(questions,data.answers)
      if(!readiness(scored,data.answers,data.seconds).ready)continue
      addSheet(bucket.counts,questions,data.answers,scored)
      bucket.n++
    }
    if(page.results.length<500)break
  }
  // Flush in sequence order so an interrupted refresh cannot skip an earlier day.
  for(const day of dirty){
    const {through_seq,n,counts}=days.get(day)
    await env.DB.prepare(
      'INSERT INTO daily_counts(quiz,day,through_seq,n,counts) VALUES (?,?,?,?,?) '+
      'ON CONFLICT(quiz,day) DO UPDATE SET through_seq=excluded.through_seq,n=excluded.n,counts=excluded.counts '+
      'WHERE excluded.through_seq>daily_counts.through_seq'
    ).bind(quiz,day,through_seq,n,JSON.stringify(counts)).run()
  }
  const counts=emptyCounts()
  let n=0
  for(const bucket of days.values()){
    n+=bucket.n
    for(const name of Object.keys(counts))counts[name]+=bucket.counts[name]
  }
  return new Response(JSON.stringify({quiz,n,counts}),{
    status:200,
    headers:{...headers,'Content-Type':'application/json','Cache-Control':'public, max-age=60'}
  })
}

async function submit(env,data){
  if(!validResponse(data))return reply(400)
  const {id,...sheet}=data
  if(!readiness(profile(questions,sheet.answers),sheet.answers,sheet.seconds).ready)return reply(422)
  const payload={...sheet,first:null,rating:null,highlight:null,unclear:[]}
  const result=await env.DB.prepare(
    'INSERT INTO responses(submission_id,payload) VALUES (?,?) ON CONFLICT(submission_id) DO NOTHING'
  ).bind(id,JSON.stringify(payload)).run()
  if(!result.success)return reply(503)
  if(result.meta.changes===1)return reply(201)
  // The previous request may have succeeded before the browser timed out.
  const found=await env.DB.prepare(
    "SELECT 1 FROM responses WHERE submission_id=? AND "+alive+
    " AND json_extract(payload,'$.quiz')=? AND json_extract(payload,'$.answers')=json(?)"
  ).bind(id,quiz,JSON.stringify(data.answers)).all()
  return reply(found.results.length?204:409)
}

async function updateFeedback(env,data){
  if(!validFeedback(data))return reply(400)
  const {id,first,rating,highlight,unclear}=data
  // First feedback wins. A retried POST never replaces choices, timing or the UTC day.
  const result=await env.DB.prepare(
    "UPDATE responses SET payload=json_set(payload,'$.first',json(?),'$.rating',?,'$.highlight',?,'$.unclear',json(?)) "+
    "WHERE submission_id=? AND "+alive+" AND json_extract(payload,'$.quiz')=? "+
    "AND json_extract(payload,'$.first') IS NULL AND json_extract(payload,'$.rating') IS NULL "+
    "AND json_extract(payload,'$.highlight') IS NULL AND json_array_length(payload,'$.unclear')=0"
  ).bind(JSON.stringify(first),rating,highlight,JSON.stringify(unclear),id,quiz).run()
  if(!result.success)return reply(503)
  if(result.meta.changes===1)return reply(204)
  const found=await env.DB.prepare(
    "SELECT 1 FROM responses WHERE submission_id=? AND "+alive+" AND json_extract(payload,'$.quiz')=?"
  ).bind(id,quiz).all()
  return reply(found.results.length?409:410)
}

export default {
  async fetch(request,env){
    const url=new URL(request.url)
    if(url.search)return reply(404)
    if(request.headers.get('Origin')!==origin)return reply(403)
    if(!['/v1/stats','/v1/responses','/v1/feedback'].includes(url.pathname))return reply(404)
    if(request.method==='OPTIONS')return reply(204)
    if(url.pathname==='/v1/stats'){
      if(request.method!=='GET')return reply(405)
      try{return await stats(env)}catch{return reply(503)}
    }
    if(request.method!=='POST')return reply(405)
    if(request.headers.get('Content-Type')?.split(';')[0].trim()!=='application/json')return reply(415)
    try{
      const key=request.headers.get('CF-Connecting-IP')||'unknown'
      if(!(await env.SUBMITS.limit({key})).success)return reply(429)
      const data=await read(request).catch(()=>null)
      return url.pathname==='/v1/feedback'?await updateFeedback(env,data):await submit(env,data)
    }catch{return reply(503)}
  },
  async scheduled(_event,env){
    await env.DB.prepare("DELETE FROM responses WHERE received_day <= date('now','-90 days')").run()
    await env.DB.prepare("DELETE FROM daily_counts WHERE day <= date('now','-90 days')").run()
  }
}
