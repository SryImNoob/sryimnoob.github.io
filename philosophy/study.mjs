import {quiz,validSubmission} from './submission.mjs'

const endpoint='https://phti-collector.sryimnoob.workers.dev/v1/responses'
const statsEndpoint='https://phti-collector.sryimnoob.workers.dev/v1/stats'
const empty=()=>Array(36).fill(0)

export function newStudy(){
  return {quiz,id:crypto.randomUUID(),elapsed:Array(36).fill(null),edits:empty(),finished:false,sent:false}
}

export function restoreStudy(value){
  if(value?.quiz!==quiz||typeof value.id!=='string'||!Array.isArray(value.elapsed)||!Array.isArray(value.edits))return null
  if(value.elapsed.length!==36||value.edits.length!==36||
    !value.elapsed.every(n=>n===null||Number.isFinite(n)&&n>=0&&n<=600000)||
    !value.edits.every(n=>Number.isInteger(n)&&n>=0&&n<=99))return null
  return value
}

// The timer is local, runs only on visible question cards and stops at 10 min per item.
export function stopwatch(){
  let active
  function stop(){
    if(!active)return
    const {study,index,start}=active
    study.elapsed[index]=Math.min(600000,(study.elapsed[index]??0)+Math.max(0,performance.now()-start))
    active=null
  }
  function start(study,index){
    stop()
    if(study&&!study.sent)active={study,index,start:performance.now()}
  }
  return {start,stop}
}

export function invitation(study,id='join-study'){
  if(study?.sent)return '<span class="sub">本轮已提交，修改答案仅影响本机报告。</span>'
  return `<div class="studyInvite">
    <label><input type="checkbox" id="${id}" ${study?'checked':''}><span>参加不记名试测 <small>可选</small></span></label>
    <span class="sub">勾选后，看完报告会自动交上这轮选择、用时和改选次数，并看到这一型有多常见、近邻和反面。不勾选也照常出报告，答案只留在本机。</span>
  </div>`
}

export function studyPanel(study,questions){
  if(!study||!study.finished)return ''
  if(study.sent&&study.noted)return '<p class="sub studyDone">本轮已提交，谢谢你！之后改选只会更新本机报告。</p>'
  if(study.sent)return `<section class="box reportPanel pilot" aria-labelledby="pilot-title">
   <div><h2 id="pilot-title">这回说中你了吗？</h2><p class="sub">答卷已提交。下面都可以跳过，不填也不影响。</p></div>
   ${feedbackFields(questions)}
   <div class="actions"><button class="btn primary" type="button" data-do="noteStudy">补上反馈</button>
   <button class="plain" type="button" data-do="skipNote">不用了</button></div>
   <span class="sub" role="status"></span>
  </section>`
  return `<section class="box reportPanel pilot" aria-labelledby="pilot-title">
   <div><h2 id="pilot-title">正在提交不记名答卷</h2><p class="sub">你开始时勾选了试测。这轮选择、用时和改选次数会自动交上，不用再点一次。</p></div>
   <div class="actions"><button class="btn primary" type="button" data-do="submitStudy" hidden>再试一次</button>
   <button class="plain" type="button" data-do="leaveStudy">不提交，退出试测</button></div>
   <span class="sub" role="status">正在提交…</span>
  </section>`
}

function feedbackFields(questions){
  return `<fieldset><legend>报告有多像你？</legend>
     <div class="rating">${[1,2,3,4,5].map(n=>'<label><input name="rating" type="radio" value="'+n+'"><span>'+n+'</span></label>').join('')}</div>
     <div class="line sub"><span>你谁啊？</span><span>偷看我聊天记录了？</span></div>
   </fieldset>
   <label>哪一段最戳你？
    <select id="highlight"><option value="">跳过</option><option value="type">人格总结</option>
    <option value="contrast">信念和选择的反差</option><option value="scene">具体选择的分析</option>
    <option value="question">最后的追问</option><option value="none">都没戳中</option></select>
   </label>
   <label>第一次做这个测验吗？
    <select id="first"><option value="">跳过</option><option value="yes">第一次</option><option value="no">以前做过</option></select>
   </label>
   <details><summary>哪些题让你觉得怎么选都不像自己？</summary>
     ${questions.map(q=>'<label class="unclear"><input type="checkbox" value="'+q.id+'">'+q.id+' · '+q.title+'</label>').join('')}
   </details>
   <p class="sub">反馈会补进同一份答卷。每轮使用随机编号，原始答卷保存 90 天。IP 仅用于短时限流，不写入答卷。清空本机记录不会撤回提交。</p>`
}

export async function sendSubmission(study,answers,feedback={}){
  const data={
    id:study.id,quiz,consent:true,answers,
    seconds:study.elapsed.map(n=>n===null?null:Math.round(n/1000)),edits:study.edits,
    first:feedback.first??null,rating:feedback.rating??null,
    highlight:feedback.highlight??null,unclear:feedback.unclear??[]
  }
  if(!validSubmission(data))throw Error('invalid submission')
  const controller=new AbortController()
  const timer=setTimeout(()=>controller.abort(),10000)
  try{
    const response=await fetch(endpoint,{method:'POST',credentials:'omit',referrerPolicy:'no-referrer',
      redirect:'error',signal:controller.signal,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
    if(![201,204].includes(response.status))throw Error('submission unavailable')
  }finally{clearTimeout(timer)}
}

export async function readStats(){
  const controller=new AbortController()
  const timer=setTimeout(()=>controller.abort(),10000)
  try{
    const response=await fetch(statsEndpoint,{method:'GET',credentials:'omit',referrerPolicy:'no-referrer',
      redirect:'error',signal:controller.signal})
    if(response.status!==200)throw Error('stats unavailable')
    const data=await response.json()
    if(data?.quiz!==quiz||!Number.isInteger(data.n)||data.n<0||!data.counts||typeof data.counts!=='object')
      throw Error('stats unavailable')
    return data
  }finally{clearTimeout(timer)}
}
