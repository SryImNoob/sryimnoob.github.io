import {profile,ranks,valid,types} from './types.mjs'
import {choice,note,interpret} from './reading.mjs'
import {newStudy,restoreStudy,stopwatch,offerPanel,studyPanel,sendSubmission,sendFeedback,canRate,readStats} from './study.mjs'
import {readiness} from './submission.mjs'
import {blend,pct,crowdPanel,crowdNote} from './crowd.mjs'
import {encodeAnswers,decodeAnswers,fineMatch,fineText,coarseText,matchPanel} from './match.mjs'
import {portrait,tint} from './art.mjs'

const $=s=>document.querySelector(s)
const app=$('#app'),modal=$('#modal'),storageKey='phti:02'
const pad=n=>String(n).padStart(2,'0')
const acts=(id,caption,cls='plain')=>`<button class="${cls}" type="button" data-do="${id}">${caption}</button>`
// The aside never changes the options or the scoring key.
const asides=[
 '当事人正在输入……','不许找导师代写。','雨越来越大了。','反例已读不回。','购物车旁听中。','好人卡限量发行。','回收站请假了。','亲友群突然解散。','赞助商在敲桌子。','存档点就在前面。','现场一片积木。','禁止抄宇宙答案。',
 '机票只等到今晚。','少数派人数为零。','模拟器也会晕车。','甩锅前请看剧本。','前任没有买票。','房东申请连麦。','系统检测到熟人。','许愿池不找零。','青春不支持退款。','老周已落子。','愿望正在催更。','此处禁止替答。',
 '西瓜头拒绝出镜。','群主正在输入……','灯泡没有投票权。','计算器开始冒烟。','印厂第五次来电。','说明书不见了。','本题由肉身作答。','两个群都在艾特你。','时间线已回滚。','策划请别装死。','讲解员等着下班。','愿望取号成功。'
]
let qs=[],answers=[],pos=0,screen='home',edit=false,timer,posterUrl='',posterFile=null
// Do not apply picks made in the old situations to the revised questions.
const revised=[2,25]
let pending=[],resume=null,study=null,submitting=null
let viewingOriginal=false
const shownAnswers=()=>viewingOriginal?study.kept.answers:answers
const watch=stopwatch()
function resumeWatch(){
  if(screen==='quiz'&&!document.hidden&&!modal.open)watch.start(study,pos)
}
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){watch.stop();if(study)save()}else resumeWatch()
})
const ios=()=>/iP(hone|ad|od)/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)
const holdSave=()=>ios()||/MicroMessenger|QQ\//i.test(navigator.userAgent)||matchMedia('(pointer:coarse)').matches
function dropPoster(){
  if(posterUrl)URL.revokeObjectURL(posterUrl)
  posterUrl='';posterFile=null
}
function canvasBlob(canvas){
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('empty')),'image/png'))
}
const count=()=>answers.filter((x,i)=>valid(qs[i],x)).length
function toast(text){
  $('#toast').textContent=text;clearTimeout(timer)
  timer=setTimeout(()=>$('#toast').textContent='',2700)
}
function save(){
  try{localStorage.setItem(storageKey,JSON.stringify({answers,pos,edition:3,pending,resume,study}))}catch{toast('本次可答，浏览器未保存进度')}
}
function load(){
  let last
  try{last=JSON.parse(localStorage.getItem(storageKey))}catch{}
  answers=qs.map((q,i)=>valid(q,last?.answers?.[i])?last.answers[i]:null)
  pos=Number.isInteger(last?.pos)&&qs[last.pos]?last.pos:0
  if(last?.edition===3){
    study=restoreStudy(last.study)
    pending=revised.filter(i=>answers[i]===null&&Array.isArray(last.pending)&&last.pending.includes(i))
    resume=Number.isInteger(last.resume)&&qs[last.resume]?last.resume:null
  }else if(last){
    pending=revised.filter(i=>answers[i]!==null)
    if(pending.length&&count()<qs.length)resume=pos
    for(const i of pending)answers[i]=null
  }
}
function paint(state,html){
  watch.stop()
  if(state!=='result')viewingOriginal=false
  screen=state
  app.innerHTML=html
  app.focus({preventScroll:true})
  window.scrollTo(0,0)
  resumeWatch()
}
function pop(title,html){
  watch.stop()
  $('#modal-title').textContent=title;$('#contents').innerHTML=html
  if(!modal.open)modal.showModal()
  modal.scrollTop=0
}
function home(){
  const n=count()
  const label=pending.length?'补答更新的 '+pending.length+' 题':n===36?'看上次的报告':n?'继续第 '+(pos+1)+' 题':'开始拷问'
  paint('home',`<section class="hero box">
    <div class="intro"><span class="tag">不严肃哲学社 · VOL. 01</span>
      <h1>你是哪种<br><em>哲学怪人？</em></h1>
      <p>嘴上说得头头是道，轮到自己会怎么选？<br>让你脑子里的哲学家和手指对个口供。</p>
      ${pending.length?'<p class="sub">第 3、26 题换了情境，其他答案都保留了。</p>':''}
      <div class="startArea">
        <div class="actions">${acts(n===36?'report':'play',label+' <span class="arrow">→</span>','btn primary')}${n?acts('reset','重新来过'):''}</div>
        <div class="num">36 道题　/　16 种人格　/　约 6 分钟</div>
      </div>
    </div>
    <div class="art">${portrait()}<span class="sticker">我思故我累。</span></div>
  </section>`)
}
function quiz(){
  const q=qs[pos],sel=answers[pos],special=q.id===13
  const pill=(q.side==='B'?'你更信哪边？':'你真的会怎么做？')
  const choices=q.options.map((text,i)=>{
    const point=special?i:i*4
    return `<button class="answer ${sel===point?'on':''}" type="button" data-do="vote-${point}" aria-pressed="${sel===point}"><b>${'甲乙丙丁'[i]}</b><span>${text}</span></button>`
  }).join('')
  const scale=special?'':`<div class="scale">${ranks.map((l,i)=>`<button type="button" class="pick ${sel===i?'on':''}" aria-label="${l}" aria-pressed="${sel===i}" data-do="vote-${i}">${['选甲','偏甲','相当','偏乙','选乙'][i]}</button>`).join('')}</div>`
  paint('quiz',`<section class="quiz">
    <div class="line">${acts('home','← 封面')}<span class="num">QUESTION ${pad(pos+1)} / 36</span>${acts('jump','题目表')}</div>
    <div class="progress" aria-label="已答 ${count()} 题">${answers.map((a,i)=>`<span class="${i===pos?'active':a!==null?'done':''}"></span>`).join('')}</div>
    <div class="box quizCard">
      <div class="line"><span class="tag" style="background:var(--${q.side==='B'?'purple':'green'})">${pill}</span><small class="aside">${asides[pos]}</small></div>
      <h1>${q.title}</h1><p class="prompt">${q.text}</p>
      <div class="opts">${choices}</div>
      ${scale}
      <p class="explain">${special?'直接点选一项。': '点整句表示明确选择，拿不准可以点「偏甲」或「偏乙」。'}${sel!==null?' 上次选了「'+(special?'甲乙丙丁'[sel]:ranks[sel])+'」。':''}</p>
    </div>
    <div class="line quizNav">${edit?acts('report','← 返回报告'):'<button class="plain" type="button" data-do="back" '+(pos===0?'disabled':'')+'>← 上一题</button>'}
      <span class="explain">已答 ${count()} / 36</span>${acts('next',sel===null?'跳过 →':pos===35?'看结果 →':'下一题 →')}</div>
    </section>`)
}
function go(n){
  watch.stop();pos=n;save();quiz()
}
function next(){
  watch.stop()
  if(study&&(pos===35||count()===36))study.finished=true
  if(pending.includes(pos)){
    pending=pending.filter(i=>i!==pos)
    if(!edit&&pending.length)return go(pending[0])
    const back=resume
    if(!pending.length)resume=null
    if(!edit&&back!==null&&back!==pos&&count()<qs.length)return go(back)
    save();report();return
  }
  if(edit||pos===35||count()===36){save();report()}else go(pos+1)
}
function traceLabel(r){
  if(r.status==='含中间项')return '有一票两边相当'
  if(r.status==='反向'&&r.gap===2&&r.key!=='M6')return '两票略偏向不同侧'
  return '信念与选择'+r.status
}
function pairLink(r){
  return acts('pair-'+r.dim,'第 '+pad(r.Bid+1)+' / '+pad(r.Aid+1)+' 题 ↗','source')
}
function snippet(r,text,type){
  return `<div class="evidence">
    ${type?'<h3>'+type+'</h3>':''}
    <div class="clue"><b>${r.name}</b>${pairLink(r)}</div>
    <div class="votes"><span class="chip ${r.status==='反向'?'reverse':''}">${r.status}</span> ${choice(r,'B')} → ${choice(r,'A')}</div>
    <p>${text}</p>
   </div>`
}
function list(rows){
  return `<div class="axis axisTitle"><span>看原题 ↓</span><span>嘴上相信</span><span>情境选择</span></div>`+rows.map(r=>`<div class="axis ${r.status==='反向'?'changed':''}">${acts('pair-'+r.dim,r.name,'')}<span>${choice(r,'B')}</span><span>${choice(r,'A')}</span></div>`).join('')
}
function showPair(r){
  const answers=shownAnswers()
  const text=['B','A'].map(t=>{
    const id=r[t+'id'],q=qs[id],x=answers[id]
    return `<div class="dlgBody"><b>${pad(q.id)} · ${q.title}</b><p>${q.text}</p>
    ${q.options.map((opt,i)=>'<p class="sub">'+('甲乙丙丁'[i])+'　'+opt+'</p>').join('')}
    <span class="chip">${x==null?'跳过':q.id===13?'选'+'甲乙丙丁'[x]:ranks[x]}</span>　${viewingOriginal?'':acts('edit-'+id,'改答案 ↗')}</div>`
  })
  const reading=note(r,answers)
  const quote=reading?`<p class="rule">${reading.burn}${reading.text??''}</p>`:''
  pop(r.name+' · '+r.status,quote+text.join('<hr>'))
}
function ensureStudy(){
  if(study)return
  try{study=newStudy();save()}catch{toast('当前浏览器暂时无法记录试测进度，仍可正常答题。')}
}
function report(original=false){
  edit=false
  if(count()){
    ensureStudy()
    if(study)study.finished=true
  }
  const changed=study?.sent&&study.kept&&study.kept.answers.some((v,i)=>v!==answers[i])
  viewingOriginal=!!(original&&changed)
  const sheet=shownAnswers()
  const scored=profile(qs,sheet)
  const {unseen,missing,ready}=readiness(scored,sheet,study?.elapsed,study?.skipped)
  const canSubmit=study&&!study.sent&&ready
  const canReview=canRate(study,sheet)
  let banner='',panel=''
  if(changed){
    const names=profile(qs,study.kept.answers).leaders.map(t=>t.name).join(' × ')||'暂不定型'
    banner=viewingOriginal
      ?`<div class="box reportPanel"><b>已提交的报告 · 只读</b><p>本机改选已保留。这里的反馈只对应提交时的答案。</p>${acts('report','返回改选后的报告','btn')}</div>`
      :`<div class="box reportPanel"><b>这是改选后的本机报告</b><p>提交时是「${names}」。改选没有上传。切回原报告可以查看提交时的对照。</p>${acts('original','查看已提交的报告','btn')}</div>`
  }
  if(study?.sent){
    if(!changed||viewingOriginal){
      if(study.kept)panel=crowdPanel(scored)
      panel+=studyPanel(study,qs,sheet)
    }
  }else if(canSubmit){
    panel=offerPanel(scored.leaders,sheet.filter(a=>a===null).length)
  }else if(count()&&study){
    const why=unseen?'还有 '+unseen+' 题需要确认，可以作答或点跳过。':'再答全 '+missing+' 组核心题就能提交。'
    panel=`<div class="box reportPanel"><b>当前是本机预览</b><p>${why}确认全部题目并答全至少 10 组核心题后，可以自愿参加试测。</p>${acts('continueStudy',unseen?'继续看题':'补答核心题','btn')}</div>`
  }
  const {rows,core,leaders,strength}=scored
  const {cross,evidence,spot,burn,ask}=interpret(scored,sheet)
  const t=leaders[0],tied=leaders.length>1
  const head=leaders.map(t=>'<span>'+t.name+'</span>').join(' × ')
  const extras=rows.slice(15).filter(r=>r.status==='反向')
  const left=answers.indexOf(null)
  const action=viewingOriginal?'':left>=0?acts('missing','补答剩余 '+(36-count())+' 题 →','btn primary'):acts('jump','回看答案','btn')
  const mottos=leaders.filter(type=>type.burn&&type.burn!==burn)
  const verdict=t?`<div class="box reportHero" style="--accent:${tint(t.id)}">
     <div><span class="tag">PHTI · ${tied?'并列主角':'NO. '+pad(t.id+1)}</span>
     <h1>${head}</h1>${mottos.map(type=>'<p class="motto">'+(tied?'「'+type.name+'」':'')+type.burn+'</p>').join('')}
     <p class="burn">${burn}</p>
     <div class="trace">${pairLink(spot)}<span>${traceLabel(spot)}</span></div>
     </div><div class="portrait">${portrait(t.id)}</div></div>
     <div class="share"><div class="actions center">${acts('poster','保存人格卡 ↓','btn primary')}${acts('share','复制结果','btn')}</div>
       <p class="sub">${mottos.length?'人格卡带上面两句。复制的文字带的是当场这句吐槽。':'图片和复制的文字都会带上面这句吐槽。'}</p>
       ${canSubmit||canReview?acts('toStudy',canReview?'去补一句反馈 ↓':'去看对照 ↓'):''}</div>
     <article class="box reportPanel"><h2>怎么就说到你了？</h2>
     ${evidence.map(e=>snippet(e.r,e.text,tied?e.type:null)).join('')}
     ${ask?'<p class="rule"><b>追问一句</b>　'+ask+'</p>':''}</article>`
   :`<div class="box reportPanel"><span class="eyebrow">PHTI · 暂不定型</span>
     <h1>${core.length<10?'证人还没到齐。':'这碗水，端得真平。'}</h1>
     <p>完整核心配对 ${core.length} / 15，其中 ${strength} 组有净倾向。至少需要 10 组完整配对、5 组有倾向，且前三名以内能分出主要方向。没有足够线索，就先不贴标签。</p>
     <div class="actions">${action}</div></div>`
  const shown=new Set(evidence.map(e=>e.r))
  const donated=core.find(r=>r.key==='M6'&&!shown.has(r))
  const extraNote=r=>snippet(r,note(r,sheet).burn)
  paint('result',`<section class="report">${banner}${verdict}
    ${panel}
    <section class="box reportPanel">
      <h2>口供对得上吗？</h2>
      <p>答全的 ${core.length} 组核心题里，${core.filter(r=>r.status==='同向').length} 组同向，${cross.length} 组反向，${core.filter(r=>r.status==='含中间项').length} 组有中间项。</p>
      ${cross.filter(r=>!shown.has(r)&&r!==donated).map(extraNote).join('')}
      ${donated?snippet(donated,note(donated,sheet).text):''}
      <p class="sub">换了情境，答案也可能换。这里比较的是你预想的选择，不能替你证明实际会怎么做。</p>
      <details><summary>15 组核心题 · 查看全部</summary>${list(rows.slice(0,15))}</details>
      <details><summary>3 组探索题 · 不参与定型</summary>${extras.map(extraNote).join('')}${list(rows.slice(15))}</details>
    </section>
    ${count()&&!viewingOriginal?matchPanel(encodeAnswers(sheet)):''}
    <div class="actions center">${t?action:''}${acts('book','翻图鉴','btn')}${viewingOriginal?acts('report','返回改选后的报告','btn'):acts('reset','清空并重测')}</div></section>`)
  if($('.crowd'))fillCrowd()
}
function resultText(){
  const answers=shownAnswers()
  const scored=profile(qs,answers)
  const {cross,burn}=interpret(scored,answers)
  const name=scored.leaders.map(t=>t.name).join(' × ')
  const tied=scored.leaders.length>1
  const mottos=scored.leaders.filter(t=>t.burn&&t.burn!==burn).map(t=>(tied?'「'+t.name+'」':'')+t.burn)
  return {type:scored.leaders[0],name,burn,mottos,note:'核心题 '+scored.core.length+' 组 · 反向 '+cross.length+' 组'}
}
// Break near the middle of each remaining line, preferably at a clause.
function cardLines(text,width){
  const lines=[]
  while(width(text)>825){
    const target=width(text)/Math.ceil(width(text)/825)
    let end=1,best=Infinity
    for(let i=1;i<text.length;i++){
      const w=width(text.slice(0,i))
      if(w>825)break
      if(/[」，。！？、]/.test(text[i])||text[i-1]==='「')continue
      const cost=Math.abs(w-target)+(/[，。！？]/.test(text[i-1])?0:150)
      if(cost<best){end=i;best=cost}
    }
    lines.push(text.slice(0,end))
    text=text.slice(end)
  }
  return [...lines,text]
}
async function poster(){
  const {type:t,name,burn,mottos,note}=resultText(),canvas=document.createElement('canvas')
  canvas.width=1000;canvas.height=1320
  const ctx=canvas.getContext('2d')
  const pic=new Image()
  pic.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(portrait(t.id).replace('<svg ','<svg width="920" height="870" '))
  await pic.decode()
  ctx.fillStyle=tint(t.id);ctx.fillRect(0,0,1000,1320)
  ctx.strokeStyle='#211e20';ctx.lineWidth=6;ctx.strokeRect(26,26,948,1268)
  ctx.textAlign='center';ctx.fillStyle='#211e20'
  const font=(n,w=800)=>{ctx.font=w+' '+n+'px "PingFang SC","Microsoft YaHei",sans-serif'}
  font(36);ctx.fillText('PHTI    /    哲 学 怪 人 图 鉴',500,115)
  ctx.drawImage(pic,220,145,560,530)
  font(88)
  const titleWidth=ctx.measureText(name).width
  if(titleWidth>870)font(Math.floor(88*870/titleWidth))
  ctx.fillText(name,500,802,870)
  const wrap=()=>text=>ctx.measureText(text).width
  let mottoSize=34,burnSize=43,mottoStep=46,burnStep=61
  const mottoLines=[],sceneLines=[]
  const fit=()=>{
    mottoLines.length=0;sceneLines.length=0
    font(mottoSize,650)
    for(const text of mottos)mottoLines.push(...cardLines(text,wrap()))
    font(burnSize,650)
    sceneLines.push(...cardLines(burn,wrap()))
  }
  fit()
  const block=()=>mottoLines.length*mottoStep+(mottoLines.length?18:0)+sceneLines.length*burnStep
  while(block()>250&&burnSize>32){
    mottoSize-=2;burnSize-=2;mottoStep-=3;burnStep-=4
    fit()
  }
  let y=968-block()/2
  font(mottoSize,650)
  for(const line of mottoLines){y+=mottoStep;ctx.fillText(line,500,y-mottoStep/2,860)}
  if(mottoLines.length)y+=18
  font(burnSize,650)
  for(const line of sceneLines){y+=burnStep;ctx.fillText(line,500,y-burnStep/2,860)}
  font(30,500);ctx.fillText(note,500,1132)
  font(32);ctx.fillText('sryimnoob.com/philosophy/',500,1230)
  const blob=await canvasBlob(canvas),filename='PHTI-'+name.replace(/[\\/:*?"<>|]/g,'')+'.png'
  dropPoster()
  try{posterFile=new File([blob],filename,{type:'image/png'})}catch{posterFile=blob}
  posterUrl=URL.createObjectURL(blob)
  if(holdSave()){
    const canShare=!!navigator.canShare?.({files:[posterFile]})
    pop('保存人格卡',`<div class="dlgBody posterSave">
      <img class="posterPreview" src="${posterUrl}" alt="${name}的人格卡">
      <p>长按图片，选择「存储图像」或「添加到照片」。</p>
      <div class="actions center">${canShare?acts('sharePoster','存储或分享','btn primary'):''}${acts('close','关闭')}</div>
    </div>`)
    return
  }
  const link=document.createElement('a')
  link.download=filename;link.href=posterUrl;link.click()
  setTimeout(dropPoster,4000)
}
async function sharePoster(){
  if(!posterFile)return
  try{await navigator.share({files:[posterFile],title:'PHTI 人格卡'})}
  catch(err){if(err?.name!=='AbortError')toast('可以长按图片保存到相册。')}
}
function openBook(){
  pop('16 种哲学怪人',types.map(t=>`<details><summary>${pad(t.id+1)}　${t.name}</summary>
    <p><strong>${t.burn}</strong></p><p>${t.read}</p><p class="rule">${t.tip}</p></details>`).join(''))
}
function rules(){
  pop('一本正经的部分',`<div class="dlgBody"><p><b>36 道题，18 次对照。</b>每个维度都问一次你相信什么，再问一次你会怎么做。答题顺序交错，甲乙方向也会交换。</p>
  <p>每题只计一个维度，按倾向记为 −2 至 +2。第 13 题用旅费去向记 ±1，动机只参与文字解读。跳过不算中立。最后三组探索维度不投票。</p>
  <p>15 组核心题分别取信念与选择的均值。每种人格有五个带方向的特征，权重依次为 3、2、2、1、1。按加权和找最贴近的类型。未答全的组不贡献分数，并列时最多展示三位主角。</p>
  <p>答全至少十组核心题且五组有净倾向，才尝试给出类型。人格和权重是创作设定，尚未经过真人样本验证。</p>
  <p>报告先放这一型的固定吐槽，再放从答卷里挑出的当场吐槽。当场这句先看信念和情境选择反差最大的一组，同样大时优先看与人格更相关的题。没有反向时，会看旅费的动机和支持人格的选择。点题号可回看、改选。人格卡带这两句。复制结果带的是当场这句。</p>
  <p>默认只在当前浏览器保存进度、生成报告。答题时本机会记下每题前台用时和改选次数。逐题作答或跳过、答全至少十组核心题后，可以自愿提交这轮选择、用时和改选次数，并查看这一型有多常见、近邻和反面。近邻和反面会带上该型的一句说明，以及你这张卷为什么靠近或不合。反馈可以之后再补，也可以不填。改选只留在本机，补评请回到提交时的报告。试测与访问统计各自独立。</p>
  <p>报告末尾可以复制带版本号的答卷串，和别人对一对。有对方的答卷串时，按 15 组核心题给出总分和同向组数。只知道对方性格时，先比两型的典型画像，再看你这张卷对上这一型。对照只在本机计算，不上传。</p>
  <p>答卷使用每轮随机编号，保存在 Cloudflare D1，90 天后按日清理，供本站改进测验。清空本机不会撤回已经提交的答卷。</p>
  ${acts('reset','清空并重测','btn')}</div>`)
}
function readFeedback(panel){
  const first=panel.querySelector('#first')?.value
  return {
    first:first?first==='yes':null,
    rating:Number(panel.querySelector('input[name=rating]:checked')?.value)||null,
    highlight:panel.querySelector('#highlight')?.value||null,
    unclear:[...panel.querySelectorAll('.unclear input:checked')].map(el=>Number(el.value))
  }
}
async function submitStudy(button){
  if(!study?.finished||study.sent||submitting||!readiness(profile(qs,answers),answers,study.elapsed,study.skipped).ready)return
  const current=study,panel=button?.closest('.pilot')||$('.pilot')
  if(!panel)return
  submitting=current
  const status=panel.querySelector('[role=status]')
  const retry=panel.querySelector('[data-do=submitStudy]')
  status.textContent='正在提交…'
  if(retry)retry.disabled=true
  panel.querySelectorAll('button').forEach(el=>el.disabled=true)
  try{
    const snapshot=answers.slice()
    const code=await sendSubmission(current,snapshot)
    if(study!==current)return
    if(code===409){
      status.textContent='这轮已提交过另一份答案。本机报告已保留，重新测试可以开始新的一轮。'
      return
    }
    current.kept={answers:snapshot}
    current.sent=true
    save()
    if(screen==='result'){
      report()
      $('.crowd')?.scrollIntoView({block:'start'})
    }
    toast('已收到这份答卷，谢谢你！')
  }catch{
    status.textContent='未能确认提交，请稍后重试。不影响本机报告。'
    const title=panel.querySelector('#pilot-title')
    if(title)title.textContent='答卷还没交上'
    if(retry){retry.disabled=false;retry.textContent='再试一次'}
    panel.querySelectorAll('button').forEach(el=>el.disabled=false)
  }finally{if(submitting===current)submitting=null}
}
async function fillCrowd(){
  const panel=$('.crowd')
  if(!panel)return
  let stats=null
  try{stats=await readStats()}catch{}
  if(!$('.crowd'))return
  panel.querySelectorAll('[data-share]').forEach(el=>{
    el.textContent=pct(blend(el.dataset.share,stats))
  })
  const note=panel.querySelector('[data-crowd-note]')
  if(note)note.textContent=crowdNote(stats)
}
async function noteStudy(button){
  if(submitting||!canRate(study,shownAnswers()))return
  const current=study,panel=button.closest('.pilot')
  submitting=current
  const status=panel.querySelector('[role=status]')
  status.textContent='正在补上反馈…'
  panel.querySelectorAll('button,input,select').forEach(el=>el.disabled=true)
  try{
    const code=await sendFeedback(current,shownAnswers(),readFeedback(panel))
    if(study!==current)return
    current.closed=code===410
    current.noted=!current.closed
    save()
    if(screen==='result'){
      $('[data-do=toStudy]')?.remove()
      const textContent=current.closed?'原答卷已过期或不存在，补评已关闭。本机报告仍可查看。':
        code===409?'这轮已经收到过反馈，保留了第一次的评价。':'反馈已补上，谢谢你！之后改选只会更新本机报告。'
      $('.pilot')?.replaceWith(Object.assign(document.createElement('p'),{className:'sub studyDone',textContent}))
    }
  }catch{
    status.textContent='反馈没有补上，可以再试一次。答卷本身已经提交。'
    panel.querySelectorAll('button,input,select').forEach(el=>el.disabled=false)
  }finally{if(submitting===current)submitting=null}
}
document.addEventListener('click',async e=>{
 const target=e.target.closest('[data-do]')
 if(!target)return
 const [op,id]=target.dataset.do.split('-'),n=Number(id)
 switch(op){
  case 'play':
    ensureStudy()
    edit=false;pos=pending[0]??pos;quiz();break
  case 'toStudy':$('.pilot')?.scrollIntoView({block:'start'});break
  case 'submitStudy':await submitStudy(target);break
  case 'noteStudy':await noteStudy(target);break
  case 'skipNote':study.noted=true;$('[data-do=toStudy]')?.remove();save();target.closest('.pilot').replaceWith(Object.assign(document.createElement('p'),{className:'sub studyDone',textContent:'本轮已提交，谢谢你！之后改选只会更新本机报告。'}));break
  case 'home': home();break
  case 'vote':
    if(screen==='quiz'&&valid(qs[pos],n)){
      if(study&&!study.sent&&answers[pos]!==null&&answers[pos]!==n)study.edits[pos]=Math.min(99,study.edits[pos]+1)
      answers[pos]=n;next()
    }break
  case 'back':go(Math.max(0,pos-1));break
  case 'next':
    if(study&&!study.sent&&answers[pos]===null&&!study.skipped.includes(pos))study.skipped.push(pos)
    next();break
  case 'reset':pop('确定从头来过？','<p>本机的答案和报告会一起清空。已提交的答卷不受影响。</p><div class="actions">'+acts('clear','清空，重来','btn primary')+acts('close','先留着')+'</div>');break
  case 'clear':
    study=null;submitting=null;answers.fill(null);pending=[];resume=null;edit=false;pos=0;try{localStorage.removeItem(storageKey)}catch{}
    ensureStudy()
    modal.close();quiz();break
  case 'original':report(true);break
  case 'continueStudy':{
    const unseen=readiness(profile(qs,answers),answers,study.elapsed,study.skipped).next
    const gap=answers.findIndex((v,i)=>v===null&&qs[i].dim<15)
    if(unseen>=0||gap>=0)go(unseen>=0?unseen:gap)
    break
  }
  case 'report':report();break
  case 'missing':go(Math.max(0,answers.indexOf(null)));break
  case 'book':openBook();break
  case 'close':modal.close();break
  case 'rules':rules();break
  case 'jump':
    pop('答题记录 · '+count()+'/36',qs.map((q,i)=>acts('edit-'+i,pad(i+1)+'　'+q.title+(answers[i]===null?'　○':'　✓'),'jumpItem')).join('')+acts('finish','查看当前结果 →','btn'));break
  case 'pair':showPair(profile(qs,shownAnswers()).rows[n]);break
  case 'finish':modal.close();report();break
  case 'edit':edit=screen==='result';modal.close();go(n);break
  case 'copyCode':{
    const text=encodeAnswers(answers)
    try{await navigator.clipboard.writeText(text);toast('答卷串已复制。')}catch{pop('复制答卷串','<p class="code">'+text+'</p>')}
    break
  }
  case 'matchPeer':{
    const out=$('#match-out')
    if(!out)break
    const raw=$('#peer-code')?.value||''
    const picked=$('#peer-type')?.value||''
    out.hidden=false
    if(raw.trim()){
      const decoded=decodeAnswers(raw,qs)
      out.innerHTML=decoded.error?'<p>'+decoded.error+'</p>':fineText(fineMatch(qs,answers,decoded.answers))
    }else out.innerHTML=coarseText(qs,answers,picked)
    out.scrollIntoView({block:'nearest'})
    break
  }
  case 'share':{
    const {name,burn}=resultText()
    const text='我的哲学人格是「'+name+'」。'+burn+' 你呢？ https://sryimnoob.com/philosophy/'
    try{await navigator.clipboard.writeText(text);toast('结果已复制，发给你的共犯吧。')}catch{pop('复制这段结果','<p>'+text+'</p>')}break
  }
  case 'poster':try{await poster()}catch{toast('保存失败，可以截屏或复制结果。')}break
  case 'sharePoster':try{await sharePoster()}catch{toast('可以长按图片保存到相册。')}break
 }
})
modal.addEventListener('close',()=>{dropPoster();resumeWatch()})
async function init(){
 const r=await fetch('./questions.json',{cache:'no-cache'})
 if(!r.ok)throw Error('题库加载失败')
 qs=await r.json()
 load();home()
}
init().catch(()=>{app.innerHTML='<p>题库暂时没加载出来。<a href="./">点这里重新加载</a></p>'})
