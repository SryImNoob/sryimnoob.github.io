// Original ink drawing. The same SVG is used by the page and the share card.
const palettes=['#afa1ff','#91e4ce','#ff9c86','#f8a7cf','#a0ccff','#b3acff','#a9e6a0','#ffab7f']
export const tint=id=>palettes[(id+8)%palettes.length]
export function portrait(id=0){
  const ink='#201e20',paper='#fff7e8',shade='#e0c9ae',tone=tint(id)
  const glasses=id%4, jersey=['#7772f5','#04ae8d','#fc6638','#e663ad'][glasses]
  const knots=[[125,195,28],[104,167,23],[107,139,27],[115,106,21],[130,86,24],[153,66,26],[186,55,26],[220,49,22],[247,56,26],[278,65,21],[299,87,23],[315,108,17]]
  const beard=[[140,207,26],[139,235,24],[151,258,25],[175,279,24],[202,294,23],[230,300,20],[250,286,26],[277,272,20],[289,246,23],[279,228,15]]
  function curls(items){
    return '<g fill="'+paper+'">'+items.map(([x,y,r])=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'"/>').join('')+
      '<path stroke="none" d="M'+items.map(([x,y])=>x+','+y).join('L')+'Z"/>'+
      items.map(([x,y,r],i)=>'<path fill="none" stroke-width="3.5" transform="translate('+x+' '+y+') rotate('+i*92+')" d="M -13 0 q 2 -15 15 -13 q 12 2 9 13 q -3 8 -9 4"/>').join('')+'</g>'
  }
  const lenses=glasses===0?
    '<path fill="#201e20" d="M145 132h100l-10 36h-63zm111 0h81l-12 35h-60z"/><path stroke="#fff7e8" stroke-width="4" d="M182 137l-16 15m31-15-22 22m110-21-15 15m31-15-22 22"/>':
    glasses===1?'<g fill="none"><circle cx="206" cy="149" r="32"/><circle cx="299" cy="149" r="30"/></g>':
    glasses===2?'<path fill="#ff9078" d="M210 167l-27-22c-19-23 12-37 27-19 17-18 42 4 23 21zm91 0-24-23c-16-19 8-37 24-18 15-19 42-2 21 20z"/>':
    '<path fill="none" d="M175 137h64v28h-64zm93 0h59v28h-59z"/>'
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 460 435" role="img" aria-label="卷发哲人戴着墨镜看手机的漫画">
    <defs><pattern id="dots${id}" width="8" height="8" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r="1.2" fill="${ink}"/></pattern></defs>
    <g stroke="${ink}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">
    <path fill="${tone}" d="M61 207L13 166l66-9-24-68 64 32 7-83 39 53 59-84 23 67 73-49-8 80 83-24-29 79 77 18-74 47 72 42-71 24 28 67-74-10 1 64-62-37-40 53-34-58-65 41 4-63-94 18 46-74-69-22z"/>
    <path fill="url(#dots${id})" stroke="none" d="M44 272l116-56 194 25 22 88-56-6v42l-210-22-56 10 32-67z"/>
    <g fill="${paper}"><path d="M47 49l6 22 22 6-22 6-6 22-6-22-22-6 22-6zM403 31l4 14 14 4-14 4-4 14-4-14-14-4 14-4zM46 362l5 15 16 6-16 3-5 18-5-18-16-3 16-6z"/></g>
    <path fill="${ink}" d="M83 377q6-71 63-92l56-29 79 12q77 17 77 106-132 35-275 3z"/>
    <path fill="${paper}" d="M118 378l11-82q57-18 49-81l79-11q-17 79 49 87l36 88z"/>
    <path fill="${shade}" stroke="none" d="M177 258l-27 32q64 67 132 11l-36-51z"/>
    <path fill="${jersey}" d="M69 378q12-63 48-79-10-27 33-33 26 41 95 57 43 11 45-41 47 4 58 45l31 69-232 7z"/>
    <path fill="none" d="M118 299q20 46 104 64m-113-59q-10 28-22 47m65-58q41 54 124 52m-145-6q27 40 95 50m32-35q48-2 54-40"/>
    <path fill="url(#dots${id})" stroke="none" d="M69 376l45-65q37 69 148 82h-97z"/>
    <g transform="rotate(${glasses===1?-8:5} 214 169)">
      ${curls(knots)}
      <path fill="${paper}" d="M167 114q58-7 88-37 9 28 49 36l-5 76q-3 49-50 67l-84-15-23-77z"/>
      <path fill="${shade}" stroke="none" d="M155 157l28-41-6 62 24 32-37 15z"/>
      <path fill="${paper}" d="M156 161c-40-33-50 36-3 39m-12-29q10-1 9 11"/>
      <g fill="${ink}" stroke="none"><ellipse cx="215" cy="149" rx="5" ry="8"/><ellipse cx="303" cy="149" rx="5" ry="8"/></g>
      <path d="M173 115q21-15 46 3m51-5 24 6" fill="none" stroke-width="8"/>
      <path fill="none" d="M131 145l49-5m54 6 36-1"/>
      ${lenses}
      <path fill="${paper}" d="M251 144l21 42-27 6"/>
      <path fill="none" d="M188 177l-4 6m14-5-4 7m91-8-4 7m15-6-3 6" stroke="#f1664a" stroke-width="4"/>
      ${curls(beard)}
      <path fill="${paper}" d="M156 200q47 24 82-9 49 13 54 48l-51-8-52 9z" stroke="none"/>
      <path fill="${paper}" d="M245 199q-30-9-53 20 32 12 52-5 19 16 39-1-12-19-38-14z"/>
      <path d="${glasses===1?'M224 238q12-12 29-4':'M219 229q24 24 51-5q-14 37-51 5z'}" fill="${ink}"/>
      <path fill="none" d="M172 209q-13 22 13 37m77 7-9 8m-49-17q-2 14 8 16"/>
    </g>
    <g transform="rotate(15 357 265)">
      <rect x="331" y="183" width="77" height="135" rx="13" fill="${ink}"/>
      <rect x="341" y="183" width="74" height="135" rx="12" fill="#fb633d"/>
      <circle cx="357" cy="200" r="8" fill="${ink}"/>
      <path fill="none" stroke="${paper}" stroke-width="6" d="M380 234v28m-12-21 24 14m0-14-24 14"/>
      <path fill="${paper}" d="M327 355q-11-24-14-58l-6-29q-2-21 15-16l16 29q17-15 43 1l29-10q17-2 11 13l-18 11q24-5 13 13l-14 9q20 0 5 16l-25 21z"/>
      <path fill="none" d="M404 296l-18 7m15 15-13 5m-51-42 16 16"/>
    </g>
    <path fill="${jersey}" d="M283 404q14-34 26-65l13-1 73 12-14 52z"/>
    <path d="M314 358l62 11m-67 2 35 5" fill="none"/>
    <path d="M74 405h328M355 154l23-24m-13 38 34-6" fill="none" stroke-width="7"/>
    </g></svg>`
}
