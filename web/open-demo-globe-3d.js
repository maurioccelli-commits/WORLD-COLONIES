(()=>{'use strict';
const canvas=document.getElementById('demoGlobe');if(!canvas)return;
const gl=canvas.getContext('webgl',{antialias:true,alpha:true});if(!gl){const r=document.getElementById('globeReadout');if(r)r.textContent='WebGL no disponible en este navegador';return}
const COLS=120,ROWS=150,PER=COLS*ROWS,verts=[],colors=[],edges=[],centers=[];
let yaw=-.55,pitch=.18,zoom=1,selected=0,drag=null,W=1,H=1,dpr=1;
function sphere(lat,lon){const c=Math.cos(lat);return[c*Math.cos(lon),Math.sin(lat),c*Math.sin(lon)]}
function color(id){if(id>16500)return[.38,.43,.48];if((id>=118&&id<=125)||(id>=168&&id<=175)||(id>=318&&id<=323))return[1,.62,.22];return[.92,.23,.27]}
function addTri(a,b,c,col){for(const p of [a,b,c]){verts.push(...p);colors.push(...col)}}
for(let y=0;y<ROWS;y++)for(let x=0;x<COLS;x++){
 const id=y*COLS+x+1,lat0=-Math.PI/2+Math.PI*y/ROWS,lat1=-Math.PI/2+Math.PI*(y+1)/ROWS,lon0=2*Math.PI*x/COLS,lon1=2*Math.PI*(x+1)/COLS;
 const a=sphere(lat0,lon0),b=sphere(lat0,lon1),c=sphere(lat1,lon1),d=sphere(lat1,lon0),col=color(id);
 // A single latitude/longitude mesh: neighboring plots reuse the same mathematical grid coordinates.
 addTri(a,c,b,col);addTri(a,d,c,col);
 edges.push(...a,...b,...b,...c,...c,...d,...d,...a);
 centers.push({id,p:sphere((lat0+lat1)/2,(lon0+lon1)/2)});
}
const vs='attribute vec3 p;attribute vec3 c;uniform mat4 m;varying vec3 v;void main(){v=c;gl_Position=m*vec4(p,1.0);}';
const fs='precision mediump float;varying vec3 v;void main(){float light=.62+.38*max(0.0,normalize(vec3(-.45,.55,.8)).z);gl_FragColor=vec4(v*light,1.0);}';
function shader(type,src){const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s}
const prog=gl.createProgram();gl.attachShader(prog,shader(gl.VERTEX_SHADER,vs));gl.attachShader(prog,shader(gl.FRAGMENT_SHADER,fs));gl.linkProgram(prog);gl.useProgram(prog);
function buffer(data,loc,size){const b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data),gl.STATIC_DRAW);const a=gl.getAttribLocation(prog,loc);gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,size,gl.FLOAT,false,0,0);return b}
const posBuf=buffer(verts,'p',3),colorBuf=buffer(colors,'c',3);const lineBuf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,lineBuf);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(edges),gl.STATIC_DRAW);
const lp=gl.getAttribLocation(prog,'p');const lc=gl.getAttribLocation(prog,'c');const matrixLoc=gl.getUniformLocation(prog,'m');
const edgeColors=new Float32Array(edges.length);for(let i=0;i<edgeColors.length;i+=3){edgeColors[i]=.16;edgeColors[i+1]=.055;edgeColors[i+2]=.075}
const cb=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,cb);gl.bufferData(gl.ARRAY_BUFFER,edgeColors,gl.STATIC_DRAW);
function mat(){const cy=Math.cos(yaw),sy=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch),s=zoom*.88,aspect=W/H;
return new Float32Array([s*cy/Math.max(1,aspect),s*sp*sy,s*cp*sy,0,0,s*cp,-s*sp,0,-s*sy/Math.max(1,aspect),s*sp*cy,s*cp*cy,0,0,0,0,1])}
function resize(){const r=canvas.getBoundingClientRect();if(!r.width||!r.height)return;dpr=Math.min(devicePixelRatio||1,1.5);W=r.width;H=r.height;canvas.width=Math.round(W*dpr);canvas.height=Math.round(H*dpr);gl.viewport(0,0,canvas.width,canvas.height);draw()}
function draw(){gl.enable(gl.DEPTH_TEST);gl.enable(gl.CULL_FACE);gl.clearColor(.035,.012,.022,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.useProgram(prog);gl.uniformMatrix4fv(matrixLoc,false,mat());gl.bindBuffer(gl.ARRAY_BUFFER,posBuf);gl.enableVertexAttribArray(lp);gl.vertexAttribPointer(lp,3,gl.FLOAT,false,0,0);gl.bindBuffer(gl.ARRAY_BUFFER,colorBuf);gl.enableVertexAttribArray(lc);gl.vertexAttribPointer(lc,3,gl.FLOAT,false,0,0);gl.drawArrays(gl.TRIANGLES,0,verts.length/3);
gl.disable(gl.CULL_FACE);gl.bindBuffer(gl.ARRAY_BUFFER,lineBuf);gl.enableVertexAttribArray(lp);gl.vertexAttribPointer(lp,3,gl.FLOAT,false,0,0);gl.bindBuffer(gl.ARRAY_BUFFER,cb);gl.enableVertexAttribArray(lc);gl.vertexAttribPointer(lc,3,gl.FLOAT,false,0,0);gl.lineWidth(1);gl.drawArrays(gl.LINES,0,edges.length/3);

const read=document.getElementById('globeReadout');if(read)read.textContent='Esfera 3D · '+(selected?'Parcela #'+selected:'18.000 parcelas')+' · zoom '+zoom.toFixed(1)+'×'}
function project(p){const cy=Math.cos(yaw),sy=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch),x=p[0]*cy-p[2]*sy,z=p[0]*sy+p[2]*cy,y=p[1]*cp-z*sp,depth=p[1]*sp+z*cp,r=Math.min(W,H)*.44*zoom;return{x:W/2+x*r,y:H/2-y*r,visible:depth>0}}
function pick(x,y){let best=0,dist=1e9;for(const o of centers){const q=project(o.p);if(!q.visible)continue;const d=Math.hypot(q.x-x,q.y-y);if(d<dist){dist=d;best=o.id}}if(best&&dist<Math.max(18,24*zoom)){selected=best;draw();if(window.selectDemoPlot)window.selectDemoPlot(best);}}
canvas.addEventListener('pointerdown',e=>{canvas.setPointerCapture(e.pointerId);drag={x:e.clientX,y:e.clientY,px:e.clientX,py:e.clientY,moved:false};canvas.classList.add('dragging')});
canvas.addEventListener('pointermove',e=>{if(!drag)return;const dx=e.clientX-drag.px,dy=e.clientY-drag.py;if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>4)drag.moved=true;drag.px=e.clientX;drag.py=e.clientY;if(drag.moved){yaw-=dx/(Math.min(W,H)*.44*zoom);pitch=Math.max(-1.45,Math.min(1.45,pitch+dy/(Math.min(W,H)*.44*zoom)));draw()}});
function end(e){if(!drag)return;if(!drag.moved){const r=canvas.getBoundingClientRect();pick(e.clientX-r.left,e.clientY-r.top)}drag=null;canvas.classList.remove('dragging')}
canvas.addEventListener('pointerup',end);canvas.addEventListener('pointercancel',()=>drag=null);canvas.addEventListener('wheel',e=>{e.preventDefault();zoom=Math.max(.75,Math.min(2.8,zoom*(e.deltaY<0?1.12:.89)));draw()},{passive:false});
document.getElementById('globePlus').onclick=()=>{zoom=Math.min(2.8,zoom*1.25);draw()};document.getElementById('globeMinus').onclick=()=>{zoom=Math.max(.75,zoom/1.25);draw()};document.getElementById('globeHome').onclick=()=>{yaw=-.55;pitch=.18;zoom=1;selected=0;draw()};
window.addEventListener('resize',resize);document.querySelectorAll('[data-view]').forEach(b=>b.addEventListener('click',()=>setTimeout(resize,80)));setTimeout(resize,0);
})();