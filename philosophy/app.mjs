import {profile,axes,ranks,valid,types} from './types.mjs'
import {portrait,tint} from './art.mjs'

const $=s=>document.querySelector(s)
const app=$('#app'),modal=$('#modal'),storageKey='phti:02'
const pad=n=>String(n).padStart(2,'0')
const acts=(id,caption,cls='plain')=>`<button class="${cls}" type="button" data-do="${id}">${caption}</button>`
// The aside never changes the options or the scoring key.
const asides=[
 '当事人正在输入……','不许找导师代写。','雨越来越大了。','反例已读不回。','购物车旁听中。','好人卡限量发行。','回收站请假了。','亲友群突然解散。','赞助商在敲桌子。','存档点就在前面。','现场一片积木。','禁止抄宇宙答案。',
 '机票只等到今晚。','少数派人数为零。','模拟器也会晕车。','甩锅前请看剧本。','前任没有买票。','房东申请连麦。','系统检测到熟人。','许愿池不找零。','青春不支持退款。','老周已落子。','愿望正在催更。','此处禁止替答。',
 '西瓜头拒绝出镜。','周一也在看你。','灯泡没有投票权。','计算器开始冒烟。','印厂第五次来电。','说明书不见了。','本题由肉身作答。','两个群都在艾特你。','时间线已回滚。','策划请别装死。','讲解员等着下班。','愿望取号成功。'
]
const punch=[
 ['有些事坐着想也能想通。遇上外星人的新手指南，你却要先把望远镜搬来。','你平时要证据，轮到交稿时，漂亮的推理也能拿到通行证。'],
 ['你给知识留了后门，给自己的童年照倒是直接盖了章。','你相信有些事能确定，轮到自己的黑历史，又决定多留一手。'],
 ['你承认全世界都可能错，给过去写注释时却愿意先听听当时的人。','你愿意尊重共识，遇到出生顺序决定上学机会，却连古人的全票通过也敢驳回。'],
 ['你想要贯穿人生的主线，却把寻找它从日程里删了。也许眼前的日子已经给足了理由。','你觉得人不需要使命，自己却偷偷给十年计划预留了工位。'],
 ['你相信善意本来就有，带孩子时却先给了一个可以照着做的示范。','你相信好习惯靠练，现场却先给孩子的同情心一次自己上场的机会。'],
 ['你说关系构成自己，介绍自己时却把十年棋友写成了个人爱好。','你说自己可以独立成立，但只剩一句话，还是把老周写进了自我介绍。'],
 ['你承认有不可逾越的线，但在这张名单上，翻倍的助学金压过了保密承诺。','你说凡事都能商量，真要拿别人的名字换钱，手却摁住了打印机。'],
 ['你承认好友有优先权，到分座位时，还是请随机数主持公道。','你说人人机会均等。暴雨一来，友谊自动升级成了优先登车卡。'],
 ['你给理性投了票，替前任难受的时候，那张票被心软当场截胡。','你信任共情，但还是把「我听着难受」和「人家不该说」分开了。'],
 ['你看重长期的热心，到了分版面的时候，仍给同样的劳动留了同样大的位置。','你主张好事同价，排版时还是给长期的善意多匀了几行字。'],
 ['你愿意承认有义务付出，面对攒了两年的旅费，却终于把自己也算进需要照顾的人里。','你认为没人有权替你掏钱包。等到真能帮人，你又自己把钱包打开了。'],
 ['理论上体验可以等价，轮到自己去旅行，你还想要一张来自现实的登机牌。','你珍惜真实经历，却也允许模拟器承包一年的风景。一次旅行和一整个人生，分量不一样。'],
 ['你支持管理欲望。相机一出现，欲望立刻聘请你当了项目经理。','你支持满足愿望，自己却先给旧相机一次翻身的机会。'],
 ['你看重安稳的住处，却没把稳定收入写进通关条件。也许你在意的是有退路。','你认可居无定所也能幸福，写游戏结局时却给角色补了一道经济保险。'],
 ['你想突破上限，但电量见底时也认得充电口。长期有野心，周末有人性。','你说想活得从容，看见那段一直唱不上的高音，又临时决定跟它拼了。'],
 ['你愿意为真相付费，初恋那笔账却选择了永久挂起。','你愿意让好回忆原封不动，手指却已经点开了情书的发件记录。'],
 ['你认可责任仍在，却没有让谴责也跟着写进结案意见。','你能在理论上免除责备，看到作品被冒用时，却想让抄袭者认真听一句批评。'],
 ['你赞成自己做主。面对十年手稿，还是想替对方买七天后悔药。','你承认有时可以强行干预，看到两次确认后，仍然把删除键还给作者。']
]
const donation=[
 '你会捐，而且觉得这份钱自己该出。别人眼里的仗义，到了你这里叫「正常操作」。',
 '你会捐，但不认这笔道德欠款。你想保住的，是善意可以由自己亲手送出去。',
 '道理已经给互助项目打了款，手指却给自己订了票。你知道代价，而且没有假装它不存在。',
 '你保留了旅行，也给排了两年队的自己留了个位置。'
]
let qs=[],answers=[],pos=0,screen='home',edit=false,timer,posterUrl='',posterFile=null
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
  try{localStorage.setItem(storageKey,JSON.stringify({answers,pos}))}catch{toast('本次可答，浏览器未保存进度')}
}
function load(){
  let last
  try{last=JSON.parse(localStorage.getItem(storageKey))}catch{}
  answers=qs.map((q,i)=>valid(q,last?.answers?.[i])?last.answers[i]:null)
  pos=Number.isInteger(last?.pos)&&qs[last.pos]?last.pos:0
}
function paint(state,html){
  screen=state
  app.innerHTML=html
  app.focus({preventScroll:true})
  window.scrollTo(0,0)
}
function pop(title,html){
  $('#modal-title').textContent=title;$('#contents').innerHTML=html
  if(!modal.open)modal.showModal()
  modal.scrollTop=0
}
function home(){
  const n=count()
  const label=n===36?'看上次的报告':n?'继续第 '+(pos+1)+' 题':'开始拷问'
  paint('home',`<section class="hero box">
    <div class="intro"><span class="tag">不严肃哲学社 · VOL. 01</span>
      <h1>你是哪种<br><em>哲学怪人？</em></h1>
      <p>嘴上说得头头是道，轮到自己会怎么选？<br>让你脑子里的哲学家和手指对个口供。</p>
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
  pos=n;save();quiz()
}
function next(){
  if(edit||pos===35||count()===36){save();report()}else go(pos+1)
}
function summary(r,t){
  const v=r[t]
  return v===null?'跳过':v===0?'两边相当':axes[r.dim][(t==='A'?3:1)+(v<0?1:0)]
}
function snippet(r){
  const pos=r.B>0?0:1
  const label=summary(r,'B')+' → '+summary(r,'A')
  const comment=r.dim===10?donation[answers[12]]:r.status==='反向'?punch[r.dim][pos]:''
  return `<div class="evidence"><b>${r.name} · ${label}</b>${comment?'<p>'+comment+'</p>':''}
   <div class="sub">${acts('pair-'+r.dim,'看原题 '+pad(r.Bid+1)+' / '+pad(r.Aid+1)+' ↗')}</div></div>`
}
function list(rows){
  return `<div class="axis axisTitle"><span>看原题 ↓</span><span>嘴上相信</span><span>情境选择</span></div>`+rows.map(r=>`<div class="axis ${r.status==='反向'?'changed':''}">${acts('pair-'+r.dim,r.name,'')}<span>${summary(r,'B')}</span><span>${summary(r,'A')}</span></div>`).join('')
}
function showPair(r){
  const text=['B','A'].map(t=>{
    const id=r[t+'id'],q=qs[id],x=answers[id]
    return `<div class="dlgBody"><b>${pad(q.id)} · ${q.title}</b><p>${q.text}</p>
    ${q.options.map((opt,i)=>'<p class="sub">'+('甲乙丙丁'[i])+'　'+opt+'</p>').join('')}
    <span class="chip">${x==null?'跳过':q.id===13?'选'+'甲乙丙丁'[x]:ranks[x]}</span>　${acts('edit-'+id,'改答案 ↗')}</div>`
  })
  pop(r.name+' · '+r.status,text.join('<hr>'))
}
function report(){
  edit=false
  const {rows,core,leaders,strength}=profile(qs,answers)
  const t=leaders[0]
  const cross=core.filter(r=>r.status==='反向').sort((a,b)=>b.gap-a.gap)
  const head=leaders.map(t=>t.name).join(' × ')
  const match=t? t.terms.filter(v=>v.points>0).sort((a,b)=>b.points-a.points).slice(0,3).map(v=>v.r):[]
  const extras=rows.slice(15).filter(r=>r.full)
  const left=answers.indexOf(null)
  const action=left>=0?acts('missing','补答剩余 '+(36-count())+' 题 →','btn primary'):acts('jump','回看答案','btn')
  const tied=leaders.length>1
  const verdict=t?`<div class="box reportHero" style="--accent:${tint(t.id)}">
     <div><span class="tag">PHTI · ${tied?'并列主角':'NO. '+pad(t.id+1)}</span>
     <h1>${head}</h1><p class="burn">${t.burn}</p></div><div class="portrait">${portrait(t.id)}</div></div>
     <div class="actions center">${acts('poster','保存人格卡 ↓','btn primary')}${acts('share','复制结果','btn')}</div>
     <article class="box reportPanel"><h2>怎么就说到你了？</h2>
     ${leaders.map(v=>`<p><b>${v.name}</b>　${v!==t?v.burn+' ':''}${v.read}</p><p class="rule">${v.tip}</p>`).join('')}
     <h3>${tied?'第一位主角的线索':'抓到的线索'}</h3>${match.map(snippet).join('')}</article>`
   :`<div class="box reportPanel"><span class="eyebrow">PHTI · 暂不定型</span>
     <h1>${core.length<10?'证人还没到齐。':'这碗水，端得真平。'}</h1>
     <p>完整核心配对 ${core.length} / 15，其中 ${strength} 组有净倾向。至少需要 10 组完整配对、5 组有倾向，且前三名以内能分出主要方向。没有足够线索，就先不贴标签。</p>
     <div class="actions">${action}</div></div>`
  const clashes=cross.filter(r=>!match.includes(r))
  const donated=core.find(r=>r.dim===10)
  const distinctive=donated&&!match.includes(donated)&&!clashes.includes(donated)?snippet(donated):''
  paint('result',`<section class="report">${verdict}
    <section class="box reportPanel">
      <h2>口供对得上吗？</h2>
      <p>答全的 ${core.length} 组核心题里，${core.filter(r=>r.status==='同向').length} 组同向，${cross.length} 组反向，${core.filter(r=>r.status==='含中间项').length} 组有中间项。</p>
      ${clashes.map(snippet).join('')}${distinctive}
      <p class="sub">换了情境，答案也可能换。这里比较的是你预想的选择，不能替你证明实际会怎么做。</p>
      <details><summary>15 组核心题 · 查看全部</summary>${list(rows.slice(0,15))}</details>
      <details><summary>3 组探索题 · 不参与定型</summary>${extras.filter(r=>r.status==='反向').map(snippet).join('')}${list(rows.slice(15))}</details>
    </section>
    <div class="actions center">${t?action:''}${acts('book','翻图鉴','btn')}${acts('reset','清空并重测')}</div></section>`)
}
function resultText(){
  const {core,leaders}=profile(qs,answers)
  return [leaders.map(t=>t.name).join(' × '),leaders[0].burn,'核心题 '+core.length+' 组 · 反向 '+core.filter(r=>r.status==='反向').length+' 组']
}
async function poster(){
  const t=profile(qs,answers).leaders[0]
  const [name,burn,note]=resultText(),canvas=document.createElement('canvas')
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
  font(88);ctx.fillText(name,500,802,870)
  font(43,650)
  let line='',y=905
  for(const c of burn){
    if(ctx.measureText(line+c).width>810){ctx.fillText(line,500,y);line='';y+=61}
    line+=c
  }
  ctx.fillText(line,500,y)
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
  <p>答题进度保存在当前浏览器。网页不向服务器提交答案。下方可清空本机记录。</p>
  ${acts('reset','清空并重测','btn')}</div>`)
}
document.addEventListener('click',async e=>{
 const target=e.target.closest('[data-do]')
 if(!target)return
 const [op,id]=target.dataset.do.split('-'),n=Number(id)
 switch(op){
  case 'play': edit=false;quiz();break
  case 'home': home();break
  case 'vote':
    if(screen==='quiz'&&valid(qs[pos],n)){answers[pos]=n;next()}break
  case 'back':go(Math.max(0,pos-1));break
  case 'next':next();break
  case 'reset':pop('确定从头来过？','<p>本机的答案和报告会一起清空。</p><br><div class="actions">'+acts('clear','清空，重来','btn primary')+acts('close','先留着')+'</div>');break
  case 'clear':
    answers.fill(null);edit=false;pos=0;try{localStorage.removeItem(storageKey)}catch{}
    modal.close();quiz();break
  case 'report':report();break
  case 'missing':go(Math.max(0,answers.indexOf(null)));break
  case 'book':openBook();break
  case 'close':modal.close();break
  case 'rules':rules();break
  case 'jump':
    pop('答题记录 · '+count()+'/36',qs.map((q,i)=>acts('edit-'+i,pad(i+1)+'　'+q.title+(answers[i]===null?'　○':'　✓'),'jumpItem')).join('')+acts('finish','查看当前结果 →','btn'));break
  case 'pair':showPair(profile(qs,answers).rows[n]);break
  case 'finish':modal.close();report();break
  case 'edit':edit=screen==='result';modal.close();go(n);break
  case 'share':{
    const text='我的哲学人格是「'+resultText()[0]+'」。'+resultText()[1]+' 你呢？ https://sryimnoob.com/philosophy/'
    try{await navigator.clipboard.writeText(text);toast('结果已复制，发给你的共犯吧。')}catch{pop('复制这段结果','<p>'+text+'</p>')}break
  }
  case 'poster':try{await poster()}catch{toast('保存失败，可以截屏或复制结果。')}break
  case 'sharePoster':try{await sharePoster()}catch{toast('可以长按图片保存到相册。')}break
 }
})
modal.addEventListener('close',dropPoster)
async function init(){
 const r=await fetch('./questions.json')
 if(!r.ok)throw Error('题库加载失败')
 qs=await r.json()
 load();home()
}
init().catch(()=>{app.innerHTML='<p>题库暂时没加载出来。<a href="./">点这里重新加载</a></p>'})
