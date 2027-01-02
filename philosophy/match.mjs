import {quiz} from './submission.mjs'
import {profile,types,axes,valid} from './types.mjs'

export const codeHead='PHTI-'+quiz+'-'
const weights=[3,2,2,1,1]

function pole(row,score){
  if(!row?.full)return '还没答全'
  if(!score)return '两边相当'
  return axes[row.dim][score>0?1:2]
}
function lean(row){
  if(!row.full)return '还没答全'
  if(!row.score)return '两边相当'
  return '偏向「'+pole(row,row.score)+'」'
}

export function encodeAnswers(answers){
  return codeHead+answers.map((value,i)=>{
    if(value===null)return '0'
    return valid({id:i+1},value)?String(value+1):''
  }).join('')
}

export function decodeAnswers(text,questions){
  const raw=String(text??'').replace(/\s+/g,'')
  if(!raw)return {error:'先贴上对方的答卷串，或只选一个性格。'}
  if(!raw.startsWith('PHTI-'))return {error:'这串不是答卷串。开头应是 '+codeHead+'。'}
  if(!raw.startsWith(codeHead))return {error:'这串属于另一版题库，不能和当前答卷对照。'}
  const body=raw.slice(codeHead.length)
  if(body.length!==36)return {error:'答卷串应有 36 位选择。'}
  const answers=[]
  for(let i=0;i<36;i++){
    const ch=body[i]
    if(ch==='0'){answers.push(null);continue}
    if(!/^[1-5]$/.test(ch))return {error:'第 '+(i+1)+' 位不是有效选择。'}
    const value=Number(ch)-1
    if(!valid(questions[i],value))return {error:'第 '+(i+1)+' 位不是这题的有效选择。'}
    answers.push(value)
  }
  if(answers.every(value=>value===null))return {error:'这串里没有作答。'}
  return {answers}
}

function pairTally(rowsA,rowsB,from,to){
  let same=0,opp=0,mid=0,miss=0,sum=0,used=0
  const gaps=[]
  for(let i=from;i<to;i++){
    const a=rowsA[i],b=rowsB[i]
    if(!a.full||!b.full){miss++;continue}
    used++
    sum+=1-Math.abs(a.score-b.score)/4
    if(!a.score||!b.score)mid++
    else if(a.score*b.score>0)same++
    else opp++
    const gap=Math.abs(a.score-b.score)
    if(gap)gaps.push({row:a,other:b,gap})
  }
  gaps.sort((x,y)=>y.gap-x.gap||x.row.dim-y.row.dim)
  return {same,opp,mid,miss,used,score:used?Math.round(sum/used*100):null,gaps}
}

export function fineMatch(questions,mine,theirs){
  const a=profile(questions,mine),b=profile(questions,theirs)
  const core=pairTally(a.rows,b.rows,0,15)
  const extra=pairTally(a.rows,b.rows,15,18)
  return {core,extra,mine:a,theirs:b}
}

function featureMap(type){
  return Object.fromEntries(type.pattern.map((token,i)=>[token.replace('-',''),{
    sign:token.startsWith('-')?-1:1,weight:weights[i]
  }]))
}

export function typeMatch(left,right){
  const a=featureMap(left),b=featureMap(right)
  const shared=[],same=[],opp=[]
  for(const key of Object.keys(a)){
    if(!b[key])continue
    shared.push(key)
    if(a[key].sign===b[key].sign)same.push(key)
    else opp.push(key)
  }
  return {shared,same,opp,clear:shared.length===0?'none':same.length===opp.length?'mixed':same.length>opp.length?'near':'far'}
}

export function sheetMatch(scored,type){
  const ranked=scored.ranking.find(item=>item.id===type.id)
  const hits=ranked.terms.filter(term=>term.points>0)
  const misses=ranked.terms.filter(term=>term.points<0).sort((a,b)=>a.points-b.points)
  const max=type.pattern.reduce((sum,token,i)=>sum+weights[i]*(token.replace('-','')==='M6'?1.5:2),0)
  return {total:ranked.total,max,hits:hits.length,misses,terms:ranked.terms}
}

function axisName(key,rows){
  return rows.find(row=>row.key===key)?.name||key
}

function gapLine(gap){
  return '「'+gap.row.name+'」上，你'+lean(gap.row)+'，对方'+lean(gap.other)+'。'
}

export function fineText(result){
  const {core,extra}=result
  if(!core.used)return '<p>核心题没有两边都答全的组，细盘先不算。</p>'
  const lines=[
    '<p>总分 <b>'+core.score+'</b>。按两边都答全的 '+core.used+' 组核心题计算，分差越小越高。</p>',
    '<p>这 '+core.used+' 组里，'+core.same+' 组同向，'+core.opp+' 组反向，'+core.mid+' 组有中间项'+(core.miss?'；另有 '+core.miss+' 组未配对，不计入':'')+'。</p>'
  ]
  if(core.gaps.length)lines.push('<p>'+core.gaps.slice(0,2).map(gapLine).join('')+'</p>')
  else lines.push('<p>答全的核心题上，两边分数相同。</p>')
  if(extra.used)lines.push('<p class="sub">加场：3 组探索题里，两边都答全的 '+extra.used+' 组有 '+extra.same+' 组同向、'+extra.opp+' 组反向。探索题不计入上面的总分。</p>')
  return lines.join('')
}

export function coarseText(questions,answers,theirName){
  const scored=profile(questions,answers)
  if(theirName==='暂不定型')return '<p>对方暂不定型，没有典型画像可比。若有答卷串，可以改做细盘。</p>'
  const theirs=types.find(type=>type.name===theirName)
  if(!theirs)return '<p>先选一个性格，或贴上答卷串。</p>'
  const parts=['<p>「'+theirs.name+'」：'+theirs.burn+'</p>']
  if(!scored.leaders.length)parts.push('<p>你这边暂不定型，没有自己的典型画像。下面只看你这张卷对上这一型。</p>')
  else for(const mine of scored.leaders){
    const pair=typeMatch(mine,theirs)
    parts.push('<p>「'+mine.name+'」：'+mine.burn+'</p>')
    if(pair.clear==='none')parts.push('<p>两型典型画像对不上。这两型的五个特征没有重叠，比不出同向或反向。</p>')
    else{
      const bits=[]
      if(pair.same.length)bits.push('同向的是'+pair.same.map(key=>'「'+axisName(key,scored.rows)+'」').join('、'))
      if(pair.opp.length)bits.push('反向的是'+pair.opp.map(key=>'「'+axisName(key,scored.rows)+'」').join('、'))
      parts.push('<p>两型典型画像共享 '+pair.shared.length+' 条特征，'+bits.join('，')+'。</p>')
    }
    const sheet=sheetMatch(scored,theirs)
    const disagree=(pair.clear==='near'&&sheet.total<0)||(pair.clear==='far'&&sheet.total>0)
    if(disagree)parts.push('<p class="sub">上一行只是型对型。你这张卷和这一型的方向不一致，以这张卷为准。</p>')
  }
  const sheet=sheetMatch(scored,theirs)
  const miss=sheet.misses[0]
  let detail='你对上「'+theirs.name+'」：加权 '+sheet.total+' / '+sheet.max+'，五个特征里 '+sheet.hits+' 条同向。'
  if(miss?.r?.full)detail+='最重的分歧在「'+miss.r.name+'」，它偏向「'+pole(miss.r,miss.r.score>0?-1:1)+'」，你偏向「'+pole(miss.r,miss.r.score)+'」。'
  else if(miss)detail+='最重的分歧在「'+(miss.r?.name||'未答全的特征')+'」，这组你还没答全。'
  else detail+='这五个特征上，你没有和它反着走的一组。'
  parts.push('<p>'+detail+'</p>')
  parts.push('<p class="sub">这是按典型画像和你这张卷来估的，不是看见了对方的选择。</p>')
  return parts.join('')
}

export function matchPanel(code){
  const options=['<option value="">只知道性格时选这里</option>','<option>暂不定型</option>',...types.map(type=>'<option>'+type.name+'</option>')]
  return `<section class="box reportPanel match" aria-labelledby="match-title">
    <h2 id="match-title">和别人对一对</h2>
    <p>你的答卷串是整张卷，只发给想对照的人。公开分享仍只带型名和吐槽。</p>
    <p class="code" id="answer-code">${code}</p>
    <div class="actions">${'<button class="btn" type="button" data-do="copyCode">复制答卷串</button>'}</div>
    <label>对方的答卷串<input id="peer-code" type="text" inputmode="text" autocomplete="off" spellcheck="false" placeholder="${codeHead}…"></label>
    <label>或者对方的性格<select id="peer-type">${options.join('')}</select></label>
    <div class="actions"><button class="btn primary" type="button" data-do="matchPeer">对照</button></div>
    <p class="sub">有答卷串时做细盘。只给性格时，先比两型的典型画像，再看你这张卷对上这一型。</p>
    <div id="match-out" class="matchOut" hidden></div>
  </section>`
}
