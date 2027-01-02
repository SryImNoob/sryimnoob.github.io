import {profile,types,axes,minCore} from './types.mjs'

// Uniform random full sheets, ties split across leaders. Not a player census.
export const priorN=300
export const prior={
  '法外编外法官':0.061079,
  '人间补丁师':0.066054,
  '赛博活菩萨':0.058252,
  '护短事务所':0.067615,
  '宇宙质检员':0.060094,
  '脑内建筑师':0.074052,
  '意义包工头':0.059288,
  '旷野野生菌':0.0644,
  '精神退休干部':0.074465,
  '快乐个体户':0.067769,
  '清醒苦行僧':0.05681,
  '唯物房东':0.067081,
  '人情考古学家':0.058308,
  '后天驯兽师':0.062477,
  '边界钉子户':0.049935,
  '理想纵火犯':0.051333,
  '暂不定型':0.000988
}

const names=[...types.map(t=>t.name),'暂不定型']

export function emptyCounts(){
  return Object.fromEntries(names.map(name=>[name,0]))
}

export function addSheet(counts,questions,answers,scored=profile(questions,answers)){
  const {leaders}=scored
  if(!leaders.length)counts['暂不定型']+=1
  else for(const type of leaders)counts[type.name]+=1/leaders.length
  return counts
}

export function blend(name,stats){
  const n=Number.isInteger(stats?.n)&&stats.n>=0?stats.n:0
  const observed=Number(stats?.counts?.[name])||0
  return (observed+priorN*(prior[name]??0))/(n+priorN)
}

export function pct(share){
  return (share*100).toFixed(1)+'%'
}

export function crowdNotes(scored){
  const {ranking,leaders}=scored
  if(scored.core.length<minCore||ranking[0].total<=0)return {near:[],opposite:[]}
  const lead=new Set(leaders.map(t=>t.id))
  const near=ranking.filter(t=>!lead.has(t.id)).slice(0,3)
  const floor=Math.min(...ranking.map(t=>t.total))
  const opposite=floor<0?ranking.filter(t=>t.total===floor):[]
  return {near,opposite}
}

function pole(row,dir){
  return axes[row.dim][dir>0?1:2]
}
function kinReason(type,kind){
  const hits=type.terms.filter(term=>kind==='near'?term.points>0:term.points<0).slice(0,2)
  if(!hits.length){
    const row=type.terms[0].r
    if(!row?.full)return '这型最看重的一组还没答全，暂时只能参考其余线索。'
    if(!row.score)return '分数挨得近。最重的「'+row.name+'」你落在中间。'
    return '分数挨得近。最重的「'+row.name+'」上，你偏向「'+pole(row,row.score)+'」。'
  }
  if(kind==='near')return '你这张答卷'+hits.map(term=>'在「'+term.r.name+'」上也偏向「'+pole(term.r,term.r.score)+'」').join('，')+'。'
  return hits.map(term=>'它在「'+term.r.name+'」上偏向「'+pole(term.r,-term.r.score)+'」，你偏向「'+pole(term.r,term.r.score)+'」。').join('')
}
function kinBlock(type,kind){
  return `<div class="kin"><p><b>「${type.name}」</b>　${type.burn}</p><p class="sub">${kinReason(type,kind)}</p></div>`
}

export function crowdPanel(scored){
  const {leaders}=scored
  if(scored.core.length<minCore)return ''
  const {near,opposite}=crowdNotes(scored)
  const share=leaders.length
    ?leaders.map(t=>'「'+t.name+'」大约占 <b data-share="'+t.name+'">…</b>').join('，')
    :'暂不定型大约占 <b data-share="暂不定型">…</b>'
  const nearLabel=leaders.length?'和你这份答卷最接近的还有':'最接近的是'
  const oppositeHead=opposite.length?'和你最不对盘的是：':'这份答卷里，没有哪个型明显站在对面。'
  return `<section class="box reportPanel crowd" aria-labelledby="crowd-title">
    <h2 id="crowd-title">提交后的对照</h2>
    <p>${share}。</p>
    ${near.length?'<p>'+nearLabel+'：</p>':'<p>各型都缺少明确支持，暂不列近邻。</p>'}
    ${near.map(type=>kinBlock(type,'near')).join('')}
    <p>${oppositeHead}</p>
    ${opposite.map(type=>kinBlock(type,'far')).join('')}
    <p class="sub" data-crowd-note>正在读取占比…</p>
  </section>`
}

export function crowdNote(stats){
  if(!stats)return '线上占比暂时读不到，先显示题库空间估计。近邻和反面只根据你这张答卷。'
  return '自愿提交样本的估计。先用题库空间占比垫了相当于 '+priorN+' 份，再和已计入的 '+stats.n+' 份真人答卷混合。这不是全体做题的人。'
}
