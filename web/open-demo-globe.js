(()=>{'use strict';
const canvas=document.getElementById('demoGlobe');if(!canvas)return;
const ctx=canvas.getContext('2d'),KEY='world-colonies-open-demo-v1',N=18000;
const CELL=Math.sqrt((4*Math.PI/N)/2.598)*.96,pts=[];
let yaw=-.55,pitch=.18,zoom=1,selected=0,drag=null,W=0,H=0,dpr=1;
for(let i=0;i<N;i++){const y=1-2*(i+.5)/N,rad=Math.sqrt(1-y*y),a=i*Math.PI*(3-Math.sqrt(5));pts.push({x:Math.cos(a)*rad,y,z:Math.sin(a)*rad,id:i+1});}
function state(){try{return JSON.parse(localStorage.getItem(KEY))||{lands:[]}}catch{return{lands:[]}}}
function status(id,owned){if(owned.has(id))return'own';if(id>16500)return'res';if((id>=118&&id<=125)||(id>=168&&id<=175)||(id>=318&&id<=323))return'rival';return'free'}
function resize(){const r=canvas.getBoundingClientRect();if(!r.width||!r.height)return;dpr=Math.min(devicePixelRatio||1,1.5);W=r.width;H=r.height;canvas.width=Math.round(W*dpr);canvas.height=Math.round(H*dpr);ctx.setTransform(dpr,0,0,dpr,0,0);draw()}
function project(p){const cy=Math.cos(yaw),sy=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch),x=p.x*cy-p.z*sy,z=p.x*sy+p.z*cy,y=p.y*cp-z*sp,depth=p.y*sp+z*cp,r=Math.min(W,H)*.405*zoom;return{x:W/2+x*r,y:H/2-y*r,depth,r}}
function cellVertices(p){const ref=Math.abs(p.y)>.9?{x:1,y:0,z:0}:{x:0,y:1,z:0};let ux=p.y*ref.z-p.z*ref.y,uy=p.z*ref.x-p.x*ref.z,uz=p.x*ref.y-p.y*ref.x;const ul=Math.hypot(ux,uy,uz)||1;ux/=ul;uy/=ul;uz/=ul;const vx=p.y*uz-p.z*uy,vy=p.z*ux-p.x*uz,vz=p.x*uy-p.y*ux;const out=[],ca=Math.cos(CELL),sa=Math.sin(CELL);for(let k=0;k<6;k++){const a=k*Math.PI/3,tx=ux*Math.cos(a)+vx*Math.sin(a),ty=uy*Math.cos(a)+vy*Math.sin(a),tz=uz*Math.cos(a)+vz*Math.sin(a);out.push({x:p.x*ca+tx*sa,y:p.y*ca+ty*sa,z:p.z*ca+tz*sa})}return out}
function draw(){if(!W||!H)return;ctx.clearRect(0,0,W,H);const s=state(),owned=new Set((s.lands||[]).map(l=>l.id)),cx=W/2,cy=H/2,r=Math.min(W,H)*.405*zoom;
const bg=ctx.createRadialGradient(cx-r*.3,cy-r*.4,r*.03,cx,cy,r*1.3);bg.addColorStop(0,'#d18bb0');bg.addColorStop(.25,'#874a83');bg.addColorStop(.62,'#462c60');bg.addColorStop(1,'#17152d');ctx.fillStyle=bg;ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.fill();
ctx.save();ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.clip();
const visible=[];for(const p of pts){const q=project(p);if(q.depth>0)visible.push({p,q})}visible.sort((a,b)=>a.q.depth-b.q.depth);
for(const {p,q} of visible){const st=status(p.id,owned),verts=cellVertices(p);ctx.beginPath();for(let k=0;k<6;k++){const v=project(verts[k]);if(k===0)ctx.moveTo(v.x,v.y);else ctx.lineTo(v.x,v.y)}ctx.closePath();ctx.globalAlpha=st==='free'?.44:.96;ctx.fillStyle=st==='own'?'#ff4545':st==='rival'?'#ffb347':st==='res'?'#75818b':'#dce9f8';ctx.fill();ctx.globalAlpha=st==='free'?.16:.55;ctx.strokeStyle='#151326';ctx.lineWidth=.55;ctx.stroke();if(p.id===selected){ctx.globalAlpha=1;ctx.strokeStyle='#fff';ctx.lineWidth=2.2;ctx.stroke()}}
ctx.restore();ctx.globalAlpha=1;ctx.strokeStyle='#e8b6dc99';ctx.lineWidth=1.5;ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.stroke();ctx.fillStyle='#fff';ctx.font='11px system-ui';ctx.textAlign='center';ctx.fillText(selected?'Parcela #'+selected:'Seleccioná una parcela',cx,H-13);document.getElementById('globeReadout').textContent='Zoom '+zoom.toFixed(1)+'× · 18.000 parcelas delimitadas'}
function pick(x,y){let best=null,dmin=Infinity;for(const p of pts){const q=project(p);if(q.depth<=0)continue;const d=Math.hypot(q.x-x,q.y-y);if(d<dmin){dmin=d;best=p}}if(best&&dmin<Math.max(13,17*zoom)){selected=best.id;draw();if(window.selectDemoPlot)window.selectDemoPlot(selected);else document.getElementById('globeReadout').textContent='Parcela #'+selected}}
canvas.addEventListener('pointerdown',e=>{canvas.setPointerCapture(e.pointerId);drag={x:e.clientX,y:e.clientY,px:e.clientX,py:e.clientY,moved:false}});
canvas.addEventListener('pointermove',e=>{if(!drag)return;const dx=e.clientX-drag.px,dy=e.clientY-drag.py;if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>4)drag.moved=true;drag.px=e.clientX;drag.py=e.clientY;if(drag.moved){yaw-=dx/Math.max(100,Math.min(W,H)*.4*zoom);pitch=Math.max(-1.35,Math.min(1.35,pitch+dy/Math.max(100,Math.min(W,H)*.4*zoom)));draw()}});
function end(e){if(!drag)return;if(!drag.moved){const r=canvas.getBoundingClientRect();pick(e.clientX-r.left,e.clientY-r.top)}drag=null}
canvas.addEventListener('pointerup',end);canvas.addEventListener('pointercancel',()=>drag=null);
canvas.addEventListener('wheel',e=>{e.preventDefault();zoom=Math.max(.8,Math.min(3.5,zoom*(e.deltaY<0?1.15:.87)));draw()},{passive:false});
document.getElementById('globePlus').onclick=()=>{zoom=Math.min(3.5,zoom*1.3);draw()};
document.getElementById('globeMinus').onclick=()=>{zoom=Math.max(.8,zoom/1.3);draw()};
document.getElementById('globeHome').onclick=()=>{yaw=-.55;pitch=.18;zoom=1;selected=0;draw()};
window.addEventListener('resize',resize);window.addEventListener('storage',draw);setInterval(draw,2500);resize();
})();