// Shared contract for the browser and Worker. Bump quiz when the answer key changes.
import {minCore} from './types.mjs'

export const quiz='0.2.0'
export const highlights=['type','contrast','scene','question','none']
const int=(v,max)=>Number.isInteger(v)&&v>=0&&v<=max
const list=(a,check)=>Array.isArray(a)&&a.length===36&&a.every(check)
const fields=(p,keys)=>p!==null&&typeof p==='object'&&!Array.isArray(p)&&
  Object.keys(p).length===keys.length&&keys.every(key=>Object.hasOwn(p,key))
const sheetKeys=['id','quiz','consent','answers','seconds','edits']
const feedbackKeys=['first','rating','highlight','unclear']
export const validId=id=>typeof id==='string'&&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)
export const validAnswers=a=>list(a,(v,i)=>v===null||int(v,i===12?3:4))&&a.some(v=>v!==null)

function sheet(p){
  return p.quiz===quiz&&p.consent===true&&validId(p.id)&&validAnswers(p.answers)&&
    list(p.seconds,v=>v===null||int(v,600))&&list(p.edits,v=>int(v,99))
}
function feedback(p){
  return [null,true,false].includes(p.first)&&(p.rating===null||int(p.rating,5)&&p.rating>=1)&&
    (p.highlight===null||highlights.includes(p.highlight))&&
    Array.isArray(p.unclear)&&p.unclear.length<=36&&p.unclear.every(v=>int(v,36)&&v>0)&&
    new Set(p.unclear).size===p.unclear.length
}

// The stored format is unchanged. Older full-payload POSTs cannot create a new sheet.
export const validSubmission=p=>fields(p,[...sheetKeys,...feedbackKeys])&&sheet(p)&&feedback(p)
export const validResponse=p=>fields(p,sheetKeys)&&sheet(p)
export const validFeedback=p=>fields(p,['id','quiz',...feedbackKeys])&&
  validId(p.id)&&p.quiz===quiz&&feedback(p)

// A skipped question has been shown (even 0 s counts). Old answered items can lack timers.
export function readiness(scored,answers,times,skipped){
  // Browsers also distinguish an explicit skip from opening the question list.
  const pending=answers.map((a,i)=>a===null&&(times?.[i]==null||skipped?.includes(i)===false))
  const unseen=pending.filter(Boolean).length
  const missing=Math.max(0,minCore-scored.core.length)
  return {unseen,missing,next:pending.indexOf(true),ready:!unseen&&!missing}
}
