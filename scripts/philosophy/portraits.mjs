// Replay the four variants with the site's actual choices, scoring and tie rules.
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {profile} from '../../philosophy/types.mjs'

const data=file=>JSON.parse(readFileSync(new URL(file,import.meta.url)))
const qs=data('../../philosophy/questions.json')
const original=data('baseline.json'),second=data('second.json'),third=data('third.json')
const scores={P:2,p:1,0:0,n:-1,N:-2}
export function replay(replaced){
  const sheets={...second}
  for(const id of replaced)sheets[id]=third[id]
  return original.sample.map(({name},i)=>{
    const answers=qs.map(q=>{
      const originalChar=original.axes[q.dim].sim[q.side==='B'?0:1][i]
      const ch=sheets[q.id]?.responses[i]??originalChar
      if(ch==='.')return null
      return q.id===13?'ABCD'.indexOf(ch):2-q.sign*scores[ch]
    })
    const result=profile(qs,answers)
    const type=result.leaders.map(t=>t.name).join(' × ')||'暂不定型'
    return {name,answers,result,type}
  })
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const runs=[[],[3],[26],[3,26]].map(replay)
  console.log('角色,上轮,只改03,只改26,两题都改')
  runs[0].forEach(({name},i)=>console.log([name,...runs.map(r=>r[i].type)].join(',')))
}
