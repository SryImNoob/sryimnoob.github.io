import {validSubmission} from '../../../philosophy/submission.mjs'

const origin='https://sryimnoob.com'
const headers={
  'Access-Control-Allow-Origin':origin,
  'Access-Control-Allow-Methods':'POST, OPTIONS',
  'Access-Control-Allow-Headers':'Content-Type',
  'Access-Control-Max-Age':'600',
  'Cache-Control':'no-store',
  'Vary':'Origin'
}
const reply=status=>new Response(null,{status,headers})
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

export default {
  async fetch(request,env){
    const url=new URL(request.url)
    if(url.pathname!=='/v1/responses'||url.search)return reply(404)
    if(request.headers.get('Origin')!==origin)return reply(403)
    if(request.method==='OPTIONS')return reply(204)
    if(request.method!=='POST')return reply(405)
    if(request.headers.get('Content-Type')?.split(';')[0].trim()!=='application/json')return reply(415)
    try{
      // Used only for short-lived edge throttling, never written to D1.
      const key=request.headers.get('CF-Connecting-IP')||'unknown'
      if(!(await env.SUBMITS.limit({key})).success)return reply(429)
      const data=await read(request).catch(()=>null)
      if(!validSubmission(data))return reply(400)
      const {id,...payload}=data
      const result=await env.DB.prepare(
        'INSERT INTO responses(submission_id,payload) VALUES (?,?) ON CONFLICT(submission_id) DO NOTHING'
      ).bind(id,JSON.stringify(payload)).run()
      if(!result.success)return reply(503)
      return reply(result.meta.changes===1?201:204)
    }catch{return reply(503)}
  },
  async scheduled(_event,env){
    await env.DB.prepare("DELETE FROM responses WHERE received_day <= date('now','-90 days')").run()
  }
}
