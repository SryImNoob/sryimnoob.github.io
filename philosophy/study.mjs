import {quiz,validId,validAnswers,validResponse,validFeedback} from './submission.mjs'

const endpoint='https://phti-collector.sryimnoob.workers.dev/v1/responses'
const feedbackEndpoint='https://phti-collector.sryimnoob.workers.dev/v1/feedback'
const statsEndpoint='https://phti-collector.sryimnoob.workers.dev/v1/stats'
const empty=()=>Array(36).fill(0)

export function newStudy(){
  return {quiz,id:crypto.randomUUID(),elapsed:Array(36).fill(null),edits:empty(),skipped:[],finished:false,sent:false}
}

export function restoreStudy(value){
  if(value?.quiz!==quiz||!validId(value.id)||!Array.isArray(value.elapsed)||!Array.isArray(value.edits))return null
  if(value.elapsed.length!==36||value.edits.length!==36||
    !value.elapsed.every(n=>n===null||Number.isFinite(n)&&n>=0&&n<=600000)||
    !value.edits.every(n=>Number.isInteger(n)&&n>=0&&n<=99))return null
  if(!Array.isArray(value.skipped))value.skipped=[]
  if(value.sent&&!validAnswers(value.kept?.answers))return {...value,kept:null}
  return value
}

export function canRate(study,shown){
  const original=study?.kept?.answers
  return !!study?.sent&&!study.noted&&!study.closed&&validAnswers(original)&&
    original.every((answer,i)=>answer===shown[i])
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

export function offerPanel(leaders,skipped){
  const note=skipped?'这轮有 '+skipped+' 道跳过的题。提交后再补答，只会更新本机报告。':'提交后再改选，只会更新本机报告。'
  const title=leaders.length>1?'想知道这几型有多常见？':leaders.length?'想知道自己的性格有多稀有？':'想知道还有多少人也没定型？'
  const detail=leaders.length
    ?'提交这轮不记名答卷，就能看到你这一型大约占多少、最像的三型，以及最不对盘的那一型。'
    :'提交这轮不记名答卷，就能看到暂不定型大约占多少。线索足够时也会显示近邻和反面。'
  return `<section class="box reportPanel pilot offer" aria-labelledby="pilot-title">
   <div><h2 id="pilot-title">${title}</h2><p>${detail}</p></div>
   <p class="sub">${note}</p>
   <div class="actions"><button class="btn primary" type="button" data-do="submitStudy">提交并查看对照</button></div>
   <p class="sub">可选。不提交也保留完整报告。会交上选择、用时和改选次数，保存 90 天，用来改进测验。</p>
   <span class="sub" role="status"></span>
  </section>`
}

export function studyPanel(study,questions,shown){
  if(!study||!study.finished||!study.sent)return ''
  if(!study.kept)return '<p class="sub studyDone">这是旧版提交记录，无法核对原答案，补评已关闭。本机报告仍可查看。</p>'
  if(study.closed)return '<p class="sub studyDone">原答卷已过期或不存在，补评已关闭。本机报告仍可查看。</p>'
  if(study.noted)return '<p class="sub studyDone">本轮已提交，谢谢你！之后改选只会更新本机报告。</p>'
  if(!canRate(study,shown))return ''
  return `<section class="box reportPanel pilot" aria-labelledby="pilot-title">
   <div><h2 id="pilot-title">这回说中你了吗？</h2><p class="sub">答卷已提交。下面都可以跳过，不填也不影响。</p></div>
   ${feedbackFields(questions)}
   <div class="actions"><button class="btn primary" type="button" data-do="noteStudy">补上反馈</button>
   <button class="plain" type="button" data-do="skipNote">不用了</button></div>
   <span class="sub" role="status"></span>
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
   <p class="sub">只补交本页反馈，不会重传答案。每轮使用随机编号，原始答卷保存 90 天。IP 仅用于短时限流，不写入答卷。清空本机记录不会撤回提交。</p>`
}

async function post(url,data){
  const controller=new AbortController()
  const timer=setTimeout(()=>controller.abort(),10000)
  try{
    const response=await fetch(url,{method:'POST',credentials:'omit',referrerPolicy:'no-referrer',
      redirect:'error',signal:controller.signal,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
    return response.status
  }finally{clearTimeout(timer)}
}

export async function sendSubmission(study,answers){
  const data={id:study.id,quiz,consent:true,answers,
    seconds:study.elapsed.map(n=>n===null?null:Math.round(n/1000)),edits:study.edits}
  if(!validResponse(data))throw Error('invalid submission')
  const status=await post(endpoint,data)
  if(![201,204,409].includes(status))throw Error('submission unavailable')
  return status
}

export async function sendFeedback(study,shown,feedback){
  const data={id:study.id,quiz,...feedback}
  if(!canRate(study,shown)||!validFeedback(data))throw Error('invalid feedback')
  const status=await post(feedbackEndpoint,data)
  if(![204,409,410].includes(status))throw Error('feedback unavailable')
  return status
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
