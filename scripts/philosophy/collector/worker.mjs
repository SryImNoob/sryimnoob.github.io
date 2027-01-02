import {validSubmission,quiz} from '../../../philosophy/submission.mjs'
import {emptyCounts,addSheet} from '../../../philosophy/crowd.mjs'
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

async function stats(env){
  const counts=emptyCounts()
  let n=0,cursor=0
  for(;;){
    const page=await env.DB.prepare(
      'SELECT seq,payload FROM responses WHERE seq>? ORDER BY seq LIMIT 500'
    ).bind(cursor).all()
    const rows=page.results||[]
    if(!rows.length)break
    for(const row of rows){
      cursor=row.seq
      try{
        const data=JSON.parse(row.payload)
        if(data?.quiz!==quiz||!Array.isArray(data.answers))continue
        addSheet(counts,questions,data.answers)
        n++
      }catch{}
    }
    if(rows.length<500)break
  }
  return new Response(JSON.stringify({quiz,n,counts}),{
    status:200,
    headers:{...headers,'Content-Type':'application/json','Cache-Control':'public, max-age=60'}
  })
}

export default {
  async fetch(request,env){
    const url=new URL(request.url)
    if(url.search)return reply(404)
    if(request.headers.get('Origin')!==origin)return reply(403)
    if(request.method==='OPTIONS'&&(url.pathname==='/v1/responses'||url.pathname==='/v1/stats'))return reply(204)
    if(url.pathname==='/v1/stats'){
      if(request.method!=='GET')return reply(405)
      try{return await stats(env)}catch{return reply(503)}
    }
    if(url.pathname!=='/v1/responses')return reply(404)
    if(request.method!=='POST')return reply(405)
    if(request.headers.get('Content-Type')?.split(';')[0].trim()!=='application/json')return reply(415)
    try{
      // Used only for short-lived edge throttling, never written to D1.
      const key=request.headers.get('CF-Connecting-IP')||'unknown'
      if(!(await env.SUBMITS.limit({key})).success)return reply(429)
      const data=await read(request).catch(()=>null)
      if(!validSubmission(data))return reply(400)
      const {id,...payload}=data
      const inserted=await env.DB.prepare(
        'INSERT INTO responses(submission_id,payload) VALUES (?,?) ON CONFLICT(submission_id) DO NOTHING'
      ).bind(id,JSON.stringify(payload)).run()
      if(!inserted.success)return reply(503)
      if(inserted.meta.changes===1)return reply(201)
      const updated=await env.DB.prepare(
        'UPDATE responses SET payload=? WHERE submission_id=?'
      ).bind(JSON.stringify(payload),id).run()
      if(!updated.success)return reply(503)
      return reply(204)
    }catch{return reply(503)}
  },
  async scheduled(_event,env){
    await env.DB.prepare("DELETE FROM responses WHERE received_day <= date('now','-90 days')").run()
  }
}
