// Shared contract for the browser and Worker. Bump quiz when the answer key changes.
export const quiz='0.2.0'
export const highlights=['type','contrast','scene','question','none']
const int=(v,max)=>Number.isInteger(v)&&v>=0&&v<=max
const list=(a,check)=>Array.isArray(a)&&a.length===36&&a.every(check)

export function validSubmission(p){
  const fields=['id','quiz','consent','answers','seconds','edits','first','rating','highlight','unclear']
  return p!==null&&typeof p==='object'&&!Array.isArray(p)&&
    Object.keys(p).length===fields.length&&fields.every(key=>Object.hasOwn(p,key))&&
    p.quiz===quiz&&p.consent===true&&typeof p.id==='string'&&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(p.id)&&
    list(p.answers,(v,i)=>v===null||int(v,i===12?3:4))&&p.answers.some(v=>v!==null)&&
    list(p.seconds,v=>v===null||int(v,600))&&list(p.edits,v=>int(v,99))&&
    [null,true,false].includes(p.first)&&(p.rating===null||int(p.rating,5)&&p.rating>=1)&&
    (p.highlight===null||highlights.includes(p.highlight))&&
    Array.isArray(p.unclear)&&p.unclear.length<=36&&p.unclear.every(v=>int(v,36)&&v>0)&&
    new Set(p.unclear).size===p.unclear.length
}
