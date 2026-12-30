const GLOBE_TOTAL=18000;
const globeState={points:[],yaw:-0.48,pitch:0.18,rotation:null,zoom:1.12,selected:0,selectionRequest:0,totalMinted:0,maxLands:GLOBE_TOTAL,drag:false,lastX:0,lastY:0,lastTrackball:null,pointers:new Map(),pinchStartDistance:0,pinchStartZoom:1,pinchLastAngle:0,interacting:false,canvas:null,ctx:null,width:0,height:0,raf:0,glError:null};
function initGlobe(){
 let canvas=$("worldGlobe");if(!canvas)return;
 globeState.canvas=canvas;
 try{globeState.gl=canvas.getContext("webgl2",{alpha:false,antialias:true,powerPreference:"high-performance"});}
 catch(error){globeState.gl=null;globeState.glError="getContext: "+(error?.message||String(error));}
 if(!globeState.gl){globeState.glError=globeState.glError||"WebGL2 no disponible";globeState.ctx=canvas.getContext("2d");}
 else if(!initGlobeRenderer()){const fallback=canvas.cloneNode(false);canvas.replaceWith(fallback);canvas=fallback;globeState.canvas=canvas;globeState.ctx=canvas.getContext("2d");}
 ensureGlobeRotation();
 if(!globeState.points.length){
  const across=120,down=150;
  // Se dejan libres las cinco filas polares de cada extremo.
  // Las 18.000 parcelas se redistribuyen entre -84° y +84°.
  const poleMarginRows=5;
  const latMin=-Math.PI/2+Math.PI*poleMarginRows/150;
  const latMax=Math.PI/2-Math.PI*poleMarginRows/150;
  globeState.gridAcross=across;globeState.gridDown=down;
  globeState.gridLatMin=latMin;globeState.gridLatMax=latMax;
  const sphere=(lat,lon)=>{
   const c=Math.cos(lat);return {x:c*Math.cos(lon),y:Math.sin(lat),z:c*Math.sin(lon)};
  };
  globeState.gridVertices=[];
  for(let row=0;row<=down;row++){
   const lat=latMin+(latMax-latMin)*row/down,line=[];
   for(let col=0;col<=across;col++){
    const lon=2*Math.PI*col/across;line.push(sphere(lat,lon));
   }
   globeState.gridVertices.push(line);
  }
  for(let row=0;row<down;row++)for(let col=0;col<across;col++){
   const lat=latMin+(latMax-latMin)*(row+.5)/down,lon=2*Math.PI*(col+.5)/across;
   globeState.points.push({...sphere(lat,lon),id:row*across+col+1,row,col});
  }
 }
 resizeGlobe();
 if(!canvas.dataset.bound){
  canvas.dataset.bound="1";
  canvas.addEventListener("pointerdown",e=>{
   if(e.button!==undefined&&e.button!==0)return;
   globeState.pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
   globeState.interacting=true;
   canvas.setPointerCapture(e.pointerId);
   if(globeState.pointers.size===2){
    const pts=[...globeState.pointers.values()];
    globeState.pinchStartDistance=Math.hypot(pts[0].x-pts[1].x,pts[0].y-pts[1].y);
    globeState.pinchStartZoom=globeState.zoom;
    globeState.pinchLastAngle=Math.atan2(pts[1].y-pts[0].y,pts[1].x-pts[0].x);
    globeState.moved=true;globeState.drag=false;
    canvas.classList.remove("dragging");return;
   }
   if(globeState.pointers.size>2)return;
   globeState.drag=true;globeState.moved=false;globeState.downX=e.clientX;globeState.downY=e.clientY;
   globeState.lastX=e.clientX;globeState.lastY=e.clientY;globeState.lastTrackball=trackballVector(e.clientX,e.clientY);canvas.classList.add("dragging");
  });
  canvas.addEventListener("pointermove",e=>{
   if(globeState.pointers.has(e.pointerId))globeState.pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
   if(globeState.pointers.size>=2){
    const pts=[...globeState.pointers.values()];
    const distance=Math.hypot(pts[0].x-pts[1].x,pts[0].y-pts[1].y);
    const angle=Math.atan2(pts[1].y-pts[0].y,pts[1].x-pts[0].x);
    let twist=angle-globeState.pinchLastAngle;
    while(twist>Math.PI)twist-=Math.PI*2;
    while(twist<-Math.PI)twist+=Math.PI*2;
    if(Math.abs(twist)>.0001){
     const half=-twist/2,roll=[Math.cos(half),0,0,Math.sin(half)];
     ensureGlobeRotation();
     globeState.rotation=qNormalize(qMultiply(roll,globeState.rotation));
     globeState.pinchLastAngle=angle;
    }
    if(globeState.pinchStartDistance>0)setGlobeZoom(globeState.pinchStartZoom*distance/globeState.pinchStartDistance,true);
    scheduleGlobeDraw();
    return;
   }
   if(!globeState.drag)return;
   if(Math.hypot(e.clientX-globeState.downX,e.clientY-globeState.downY)>5)globeState.moved=true;
   if(globeState.moved){
    const next=trackballVector(e.clientX,e.clientY),previous=globeState.lastTrackball||next;
    const delta=qFromTo(previous,next);
    globeState.rotation=qNormalize(qMultiply(delta,globeState.rotation));
    globeState.lastTrackball=next;globeState.lastX=e.clientX;globeState.lastY=e.clientY;
    scheduleGlobeDraw();
   }
  });
  const stop=e=>{
   globeState.pointers.delete(e.pointerId);
   if(globeState.pointers.size>0){globeState.drag=false;globeState.interacting=false;canvas.classList.remove("dragging");drawGlobe();return}
   if(!globeState.drag)return;
   const wasClick=!globeState.moved;
   globeState.drag=false;globeState.interacting=false;canvas.classList.remove("dragging");drawGlobe();
   if(wasClick){
    const rect=canvas.getBoundingClientRect();
    const hit=hitGlobe(e.clientX-rect.left,e.clientY-rect.top);
    if(hit)selectGlobeLand(hit.id);
   }
  };
  canvas.addEventListener("pointerup",stop);canvas.addEventListener("pointercancel",e=>{globeState.pointers.delete(e.pointerId);globeState.drag=false;globeState.interacting=false;canvas.classList.remove("dragging");drawGlobe()});
  canvas.addEventListener("wheel",e=>{e.preventDefault();setGlobeZoom(globeState.zoom*(e.deltaY<0?1.22:1/1.22))},{passive:false});
  $("globeZoomIn").addEventListener("click",()=>setGlobeZoom(globeState.zoom*1.35));
  $("globeZoomOut").addEventListener("click",()=>setGlobeZoom(globeState.zoom/1.35));
  $("globeReset").addEventListener("click",()=>{globeState.yaw=-.48;globeState.pitch=.18;globeState.rotation=null;ensureGlobeRotation();globeState.zoom=1.12;drawGlobe()});
  const closeTargetPanel=$("closeTargetPanel");
  if(closeTargetPanel)closeTargetPanel.addEventListener("click",()=>{globeState.selectionRequest++;$("targetPanel")?.classList.add("hidden")});
  window.addEventListener("resize",resizeGlobe);
 }
 drawGlobe();
}
function resizeGlobe(){
 const c=globeState.canvas;if(!c)return;
 const rect=c.getBoundingClientRect(),dpr=Math.min(window.devicePixelRatio||1,1);
 if(!rect.width||!rect.height)return;
 globeState.width=rect.width;globeState.height=rect.height;
 c.width=Math.round(rect.width*dpr);c.height=Math.round(rect.height*dpr);
 if(globeState.ctx)globeState.ctx.setTransform(dpr,0,0,dpr,0,0);drawGlobe();
}
function projectGlobe(p){
 ensureGlobeRotation();
 const rotated=qRotate(globeState.rotation,[p.x,p.y,p.z]);
 const x=rotated[0],y=rotated[1],depth=rotated[2];
 const r=Math.min(globeState.width,globeState.height)*.445*globeState.zoom;
 return {x:globeState.width/2+x*r,y:globeState.height/2-y*r,depth,r};
}
function scheduleGlobeDraw(){if(globeState.raf)return;globeState.raf=requestAnimationFrame(()=>{globeState.raf=0;drawGlobe()})}
function drawGlobe(){
 if(globeState.gl){drawGlobeWebGL();return;}
 const {ctx,width,height,points}=globeState;if(!ctx||!width||!height)return;
 ctx.clearRect(0,0,width,height);
 // Espacio profundo con nebulosa violeta y magenta, como la referencia visual de Colony.
 const bg=ctx.createLinearGradient(0,0,width,height);
 bg.addColorStop(0,"#090713");bg.addColorStop(.48,"#100b20");bg.addColorStop(1,"#050710");
 ctx.fillStyle=bg;ctx.fillRect(0,0,width,height);
 for(let i=0;i<42;i++){
  const sx=((i*127.1+41)%997)/997*width,sy=((i*311.7+17)%991)/991*height;
  ctx.fillStyle=i%3===0?"#e7c8ff33":"#dce5eb22";
  ctx.beginPath();ctx.arc(sx,sy,.55,0,Math.PI*2);ctx.fill();
 }
 const cx=width/2,cy=height/2,r=Math.min(width,height)*.445*globeState.zoom;
 ctx.strokeStyle="#aab7c015";ctx.lineWidth=1;
 for(let k=0;k<3;k++){ctx.beginPath();ctx.ellipse(cx,cy,r*(1.2+k*.16),r*(.25+k*.055),-.22,0,Math.PI*2);ctx.stroke()}
 const glow=ctx.createRadialGradient(cx-r*.32,cy-r*.38,r*.025,cx,cy,r*1.12);
 // Superficie roja opaca y uniforme: los polos libres usan exactamente este mismo fondo.
 glow.addColorStop(0,"#b94b55");glow.addColorStop(.18,"#963640");glow.addColorStop(.48,"#702832");glow.addColorStop(.78,"#4b1d2b");glow.addColorStop(1,"#281522");
 ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.fillStyle=glow;ctx.fill();
 ctx.save();ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.clip();
 // Durante el gesto se omite el detalle decorativo para priorizar la respuesta táctil.
 if(!globeState.interacting){
 // Textura planetaria: mares oscuros, relieve mineral, cráteres y vetas bajo la cuadrícula.
 const terrainSeed=(n)=>{const v=Math.sin(n*127.1+311.7)*43758.5453;return v-Math.floor(v)};
 for(let n=0;n<190;n++){
  const a=terrainSeed(n+4)*Math.PI*2,rad=Math.sqrt(terrainSeed(n+91))*.94*r;
  const tx=cx+Math.cos(a)*rad,ty=cy+Math.sin(a)*rad*.82,sz=2+terrainSeed(n+207)*Math.max(3,r*.055);
  ctx.beginPath();ctx.ellipse(tx,ty,sz*1.45,sz*.72,a,0,Math.PI*2);
  ctx.fillStyle=n%4===0?"#d8b9df12":n%4===1?"#160d2410":"#d6c7e20b";ctx.fill();
  ctx.strokeStyle="#e7d7ef0c";ctx.lineWidth=.7;ctx.stroke();
 }
 for(let n=0;n<26;n++){
  const a=terrainSeed(n+601)*Math.PI*2,rad=Math.sqrt(terrainSeed(n+809))*.9*r;
  const tx=cx+Math.cos(a)*rad,ty=cy+Math.sin(a)*rad*.86,sz=4+terrainSeed(n+997)*r*.035;
  ctx.beginPath();ctx.arc(tx,ty,sz,0,Math.PI*2);ctx.strokeStyle="#f7c8e52b";ctx.lineWidth=1;ctx.stroke();
  ctx.beginPath();ctx.arc(tx-sz*.2,ty-sz*.2,sz*.58,0,Math.PI*2);ctx.strokeStyle="#140d252b";ctx.stroke();
 }
 // Guías geográficas muy sutiles bajo los límites de las parcelas.
 ctx.strokeStyle="#e6a9d51c";ctx.lineWidth=1;
 for(let lat=-60;lat<=60;lat+=30){
  const yy=cy-Math.sin(lat*Math.PI/180)*r,rx=Math.cos(lat*Math.PI/180)*r;
  ctx.beginPath();ctx.ellipse(cx,yy,rx,r*.105,0,0,Math.PI*2);ctx.stroke();
 }
 for(let k=0;k<6;k++){ctx.beginPath();ctx.ellipse(cx,cy,r*Math.abs(Math.cos(k*Math.PI/6)),r,0,0,Math.PI*2);ctx.stroke()}
 }
 const across=globeState.gridAcross,down=globeState.gridDown;
 ensureGlobeRotation();
 const step=1;
 // Transformar todos los vértices una sola vez por fotograma.
 const q=globeState.rotation;
 const w=q[0],xq=q[1],yq=q[2],zq=q[3];
 const m00=1-2*(yq*yq+zq*zq),m01=2*(xq*yq-w*zq),m02=2*(xq*zq+w*yq);
 const m10=2*(xq*yq+w*zq),m11=1-2*(xq*xq+zq*zq),m12=2*(yq*zq-w*xq);
 const m20=2*(xq*zq-w*yq),m21=2*(yq*zq+w*xq),m22=1-2*(xq*xq+yq*yq);
 const vertices=globeState.gridVertices,projected=[];
 for(let row=0;row<=down;row++){
  const line=[];
  for(let col=0;col<=across;col++){
   const p=vertices[row][col],rx=m00*p.x+m01*p.y+m02*p.z,ry=m10*p.x+m11*p.y+m12*p.z,rz=m20*p.x+m21*p.y+m22*p.z;
   line.push({x:cx+rx*r,y:cy-ry*r,depth:rz});
  }
  projected.push(line);
 }
 // Un path de relleno por estado y una sola pasada por cada línea de grilla.
 const ownPath=new Path2D(),occupiedPath=new Path2D(),freePath=new Path2D(),gridPath=new Path2D();
 let selectedPath=null;
 for(let row=0;row<down;row++){
  for(let col=0;col<across;col++){
   const p=points[row*across+col],a=projected[row][col],b=projected[row][col+1],c=projected[row+1][col+1],d=projected[row+1][col];
   const depth=(a.depth+b.depth+c.depth+d.depth)/4;
   if(depth<=0)continue;
   const previewOwned=!wallet&&(p.id===118||p.id===119||p.id===168||p.id===169);
   const previewOccupied=!wallet&&((p.id>=118&&p.id<=125)||(p.id>=168&&p.id<=175)||(p.id>=318&&p.id<=323));
   const occupied=wallet?globeOccupiedIds.has(p.id):previewOccupied;
   const own=wallet?occupied&&ownedIds.includes(p.id):previewOwned;
   const path=own?ownPath:occupied?occupiedPath:freePath;
   path.moveTo(a.x,a.y);path.lineTo(b.x,b.y);path.lineTo(c.x,c.y);path.lineTo(d.x,d.y);path.closePath();
   if(p.id===globeState.selected){
    selectedPath=new Path2D();selectedPath.moveTo(a.x,a.y);selectedPath.lineTo(b.x,b.y);selectedPath.lineTo(c.x,c.y);selectedPath.lineTo(d.x,d.y);selectedPath.closePath();
   }
  }
 }
 // Cada segmento horizontal/vertical se traza una sola vez, no cuatro veces por celda.
 for(let row=0;row<=down;row++){
  for(let col=0;col<across;col++){
   const a=projected[row][col],b=projected[row][col+1];
   if(a.depth>0||b.depth>0){gridPath.moveTo(a.x,a.y);gridPath.lineTo(b.x,b.y);}
  }
 }
 for(let col=0;col<=across;col++){
  for(let row=0;row<down;row++){
   const a=projected[row][col],b=projected[row+1][col];
   if(a.depth>0||b.depth>0){gridPath.moveTo(a.x,a.y);gridPath.lineTo(b.x,b.y);}
  }
 }
 ctx.fillStyle="#d66b78";ctx.globalAlpha=.96;ctx.fill(ownPath);
 ctx.fillStyle="#ffb000";ctx.globalAlpha=.90;ctx.fill(occupiedPath);
 ctx.fillStyle="#dcecff";ctx.globalAlpha=.12;ctx.fill(freePath);
 ctx.globalAlpha=1;ctx.strokeStyle="#000000";ctx.lineWidth=Math.max(.8,1.05*Math.min(2.8,Math.sqrt(globeState.zoom)));ctx.stroke(gridPath);
 if(selectedPath){
  ctx.save();ctx.globalAlpha=1;ctx.shadowColor="#ffffff";ctx.shadowBlur=13;
  ctx.strokeStyle="#ffffff";ctx.lineWidth=Math.max(3.2,3.8*Math.min(2.8,Math.sqrt(globeState.zoom)));ctx.stroke(selectedPath);
  ctx.shadowBlur=0;ctx.globalAlpha=.48;ctx.fillStyle="#ffffff";ctx.fill(selectedPath);
  ctx.globalAlpha=1;ctx.strokeStyle="#17232b";ctx.lineWidth=Math.max(1.2,1.5*Math.min(2.8,Math.sqrt(globeState.zoom)));ctx.stroke(selectedPath);ctx.restore();
 }
 ctx.restore();ctx.globalAlpha=1;
 ctx.strokeStyle="#f6b5dcaa";ctx.lineWidth=1.4;ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.stroke();
 const atmosphere=ctx.createRadialGradient(cx,cy,r*.92,cx,cy,r*1.16);
 atmosphere.addColorStop(0,"#f16bb500");atmosphere.addColorStop(.72,"#e55aa522");atmosphere.addColorStop(1,"#c84bce77");
 ctx.fillStyle=atmosphere;ctx.beginPath();ctx.arc(cx,cy,r*1.08,0,Math.PI*2);ctx.fill();
 $("globeZoomLabel").textContent="Zoom "+globeState.zoom.toFixed(1)+"×";
 $("globeSelectionLabel").textContent=globeState.selected?"Parcela #"+globeState.selected:"Ninguna parcela seleccionada";
}
function hitGlobe(x,y){
 // Convertir el toque a una coordenada exacta sobre la semiesfera visible.
 // Buscar el centro más cercano falla en los polos porque allí las celdas
 // convergen y sus centros quedan separados por menos de un píxel.
 const radius=Math.min(globeState.width,globeState.height)*.445*globeState.zoom;
 if(radius>0){
  const sx=(x-globeState.width/2)/radius;
  const sy=(globeState.height/2-y)/radius;
  const rr=sx*sx+sy*sy;
  if(rr<=1){
   const cameraDepth=Math.sqrt(Math.max(0,1-rr));
   // Invertir exactamente la orientación 3D aplicada al planeta.
   ensureGlobeRotation();
   const world=qRotate([globeState.rotation[0],-globeState.rotation[1],-globeState.rotation[2],-globeState.rotation[3]],[sx,sy,cameraDepth]);
   const worldX=world[0],worldY=world[1],worldZ=world[2];
   const lat=Math.asin(Math.max(-1,Math.min(1,worldY)));
   let lon=Math.atan2(worldZ,worldX);
   if(lon<0)lon+=Math.PI*2;
   // Los casquetes polares quedan libres: no corresponden a ninguna parcela.
   if(lat<globeState.gridLatMin||lat>globeState.gridLatMax)return null;
   const row=Math.max(0,Math.min(globeState.gridDown-1,
    Math.floor((lat-globeState.gridLatMin)/(globeState.gridLatMax-globeState.gridLatMin)*globeState.gridDown)));
   const col=Math.max(0,Math.min(globeState.gridAcross-1,
    Math.floor(lon/(Math.PI*2)*globeState.gridAcross)));
   return globeState.points[row*globeState.gridAcross+col]||null;
  }
 }
 return null;
}
function setGlobeZoom(z,deferDraw=false){
 const next=Math.max(.85,Math.min(7.0,z));
 if(Math.abs(next-globeState.zoom)<.001)return;
 globeState.zoom=next;if(!deferDraw)drawGlobe();
}
async function selectGlobeLand(id){
 const request=++globeState.selectionRequest;
 const isCurrent=()=>request===globeState.selectionRequest&&globeState.selected===id;
 $("targetPanel").classList.remove("hidden");
 globeState.selected=id;drawGlobe();$("targetUpgradePanel").style.display="none";
 $("targetHeader").style.display="";$("targetParcelInfo").style.display="";$("targetStats").style.display="";$("targetNotice").style.display="";
 setText("targetTitle","#"+id);setText("targetDefense","—");setText("targetAccumulated","—");setText("targetLandState","—");setText("targetStatus","Consultando");
 notice("targetNotice","Consultando datos de la parcela…");
 $("targetAttackBtn").disabled=true;$("targetAttackBtn").style.display="none";
 $("targetAttackBoostBtn").disabled=true;$("targetAttackBoostBtn").style.display="none";
 $("targetShieldBtn").disabled=true;$("targetShieldBtn").style.display="none";
 setDisabled("targetBuyBtn",true);
 if(!land||!provider){
  const own=!wallet&&(id===118||id===119||id===168||id===169);
  const occupied=!wallet&&((id>=118&&id<=125)||(id>=168&&id<=175)||(id>=318&&id<=323));
  setText("targetLandState",own?"Tuya":occupied?"Ocupada":"Disponible");
  setText("targetStatus",own?"Tuya":occupied?"Ocupada":"Disponible");
  setText("targetAccumulated","—");setText("targetDefense","—");
  $("targetHeader").style.display="";$("targetParcelInfo").style.display="";$("targetStats").style.display="";$("targetNotice").style.display="";
  notice("targetNotice",wallet?"La vista del mundo está disponible. Los datos reales de esta parcela aparecerán cuando estén configurados los contratos de la temporada.":"Vista previa visual. Conectá tu billetera para consultar los datos reales.");
  updateTargetBuyButton();
  return;
 }
 try{
  const owner=await land.ownerOf(id).catch(()=>null);
  if(!isCurrent())return;
  if(!owner){
   setText("targetTitle","#"+id);setText("targetDefense","—");setText("targetAccumulated","0 "+tokenSymbol);
   setText("targetLandState","Disponible");setText("targetStatus","Disponible");
   notice("targetNotice","Parcela disponible. La compra se realiza desde Mis parcelas.");
   updateTargetBuyButton();return;
  }
  const mine=owner.toLowerCase()===wallet.toLowerCase();
  const [pending,defenseAvailable,seasonState,combatPhase]=await Promise.all([
   production?production.pendingProduction(id):[0n,0n],
   progression?progression.defensePercentageOf(id):0n,
   manager.seasonState(seasonId),
   manager.currentSeasonPhase(seasonId)
  ]);
  if(!isCurrent())return;
  const accumulated=pending[1]??pending.amount??0n;
  setText("targetLandState",mine?"Tuya":"Ocupada");
  setText("targetStatus",mine?"Tuya":"Ocupada");updateTargetBuyButton();
  $("targetHeader").style.display="";$("targetParcelInfo").style.display="";$("targetStats").style.display="";$("targetNotice").style.display="";
  setText("targetAccumulated",fmt(accumulated,tokenDecimals)+" "+tokenSymbol);
  setText("targetDefense",fmt(defenseAvailable,tokenDecimals)+"%");
  notice("targetNotice",mine?"Esta parcela pertenece a tu colonia.":combat?"Territorio ocupado. Solo está expuesta la producción que todavía no fue reclamada.":"El combate todavía no está configurado.",mine?"warn":combat?"good":"warn");
  if(mine&&progression){
   const [levelRaw,specializationRaw]=await Promise.all([progression.levelOf(id),progression.specializationOf(id)]);
   if(!isCurrent())return;
   const level=Number(levelRaw),specialization=Number(specializationRaw);
   const cost=ethers.parseUnits(String(10*Math.pow(2,level-1)),tokenDecimals);
   let cooldownRemaining=null;
   try{
    const [nextUpgradeAt,latestBlock]=await Promise.all([progression.nextUpgradeAt(id),provider.getBlock("latest")]);
    if(!isCurrent())return;
    cooldownRemaining=Math.max(0,Number(nextUpgradeAt)-Number(latestBlock.timestamp));
   }catch{
    if(!isCurrent())return;
    cooldownRemaining=null;
   }
   $("targetUpgradePanel").style.display=Number(seasonState)===2&&level<10?"":"none";
   $("landSpecialization").value=String(specialization);$("landSpecialization").disabled=level>1;
   const cooldownText=cooldownRemaining===null?" · No se pudo verificar el cooldown on-chain":cooldownRemaining>0?" · Disponible en "+timeString(cooldownRemaining):" · Mejora disponible";
   setText("targetUpgradeCost","Nivel "+level+" → "+(level+1)+" · costo "+fmtExact(cost,tokenDecimals)+" CLY"+cooldownText);
   const freeBalance=await token.freeBalanceOf(wallet);
   if(!isCurrent())return;
   setDisabled("upgradeLandBtn",level>=10||cooldownRemaining===null||cooldownRemaining>0||freeBalance<cost);
  }else $("targetUpgradePanel").style.display="none";

  const [usedRaw,playerWindow,currentWindow,avatarCount,balance,lastTargetWindow,boosts,shields,shieldUntil]=await Promise.all([
   combat?combat.attacksUsedInWindow(wallet):0n,
   combat?combat.attackWindowOf(wallet):0n,
   combat?combat.currentAttackWindow(wallet):0n,
   avatarNFT?avatarNFT.avatarCountOf(wallet):0n,
   token?token.balanceOf(wallet):0n,
   combat?combat.lastAttackWindowPlusOne(wallet,id):0n,
   combatConsumables?combatConsumables.attackBoostBalanceOf(wallet):0n,
   combatConsumables?combatConsumables.shieldBalanceOf(wallet):0n,
   combatConsumables?combatConsumables.shieldActiveUntil(id):0n
  ]);
  if(!isCurrent())return;
  const used=BigInt(playerWindow)===BigInt(currentWindow)?BigInt(usedRaw):0n;
  const perAvatar=avatarCount>0n?balance/avatarCount:0n;
  const attackPercent=attackPercentForTokens(perAvatar);
  const alreadyTargeted=BigInt(lastTargetWindow)===BigInt(currentWindow)+1n;
  const attackPhase=Number(combatPhase)===2||Number(combatPhase)===3;
  const canAttack=!mine&&!!combat&&attackPhase&&avatarCount>used&&attackPercent>0&&accumulated>0n&&!alreadyTargeted;
  setDisabled("targetAttackBtn",!canAttack);$("targetAttackBtn").style.display=canAttack?"":"none";
  const boostButton=$("targetAttackBoostBtn");
  if(boostButton){boostButton.style.display=canAttack&&boosts>0n?"":"none";boostButton.disabled=!canAttack||boosts===0n;}
  const shieldButton=$("targetShieldBtn");
  if(shieldButton){shieldButton.style.display=mine&&!!combatConsumables?"":"none";shieldButton.disabled=!mine||shields===0n||BigInt(shieldUntil)>BigInt(Math.floor(Date.now()/1000));}
  if(!mine&&combat&&!canAttack){
   const reason=accumulated===0n?"Esta parcela no tiene producción pendiente sin reclamar.":!attackPhase?"Los ataques no están habilitados en esta fase.":alreadyTargeted?"Ya atacaste esta parcela durante esta ronda de seis horas.":avatarCount<=used?"Ya utilizaste los ataques disponibles para tus avatares en esta ronda.":attackPercent===0?"No alcanzás el mínimo de CLY por avatar para atacar.":"No se puede atacar en este momento.";
   notice("targetNotice",reason,"warn");
  }
 }catch(e){
  if(!isCurrent())return;
  setText("targetLandState","No disponible");setText("targetStatus","Error");updateTargetBuyButton();$("targetAttackBtn").style.display="none";
  notice("targetNotice","No se pudieron consultar los datos de esta parcela.");
 }
}
async function attackSelectedLand(){
 if(!globeState.selected)return;
 $("targetLand").value=String(globeState.selected);
 await attackLand();
}
async function attackSelectedLandWithBoost(){
 if(!globeState.selected)return;
 $("targetLand").value=String(globeState.selected);
 await attackLandWithBoost();
}

function initGlobeRenderer(){
 const gl=globeState.gl;
 if(!gl)return false;
 const vertex=`#version 300 es
 precision highp float;
 uniform vec4 u_quat;
 uniform float u_radius;
 uniform float u_width;
 uniform float u_height;
 uniform highp int u_basePass;
 in float a_status;
 out vec2 v_uv;
 out float v_depth;
 out float v_status;
 flat out float v_id;
 vec3 rotateQ(vec3 v){vec3 q=u_quat.xyz;return v+2.0*cross(q,cross(q,v)+u_quat.w*v);}
 void main(){
  if(u_basePass==1){
   vec2 p;
   if(gl_VertexID==0)p=vec2(-1.0,-1.0);
   else if(gl_VertexID==1)p=vec2(1.0,-1.0);
   else if(gl_VertexID==2)p=vec2(1.0,1.0);
   else if(gl_VertexID==3)p=vec2(-1.0,-1.0);
   else if(gl_VertexID==4)p=vec2(1.0,1.0);
   else p=vec2(-1.0,1.0);
   v_uv=p*.5+.5;v_depth=1.0;v_status=0.0;v_id=0.0;gl_Position=vec4(p,0.0,1.0);return;
  }
  int id=gl_InstanceID;
  int row=id/120;int col=id-row*120;
  vec2 uv;
  if(gl_VertexID==0)uv=vec2(0.0,0.0);
  else if(gl_VertexID==1)uv=vec2(1.0,0.0);
  else if(gl_VertexID==2)uv=vec2(1.0,1.0);
  else if(gl_VertexID==3)uv=vec2(0.0,0.0);
  else if(gl_VertexID==4)uv=vec2(1.0,1.0);
  else uv=vec2(0.0,1.0);
  float latMin=-1.46607657;float latMax=1.46607657;
  float lat=mix(latMin,latMax,(float(row)+uv.y)/150.0);
  float lon=6.28318530718*(float(col)+uv.x)/120.0;
  vec3 p=vec3(cos(lat)*cos(lon),sin(lat),cos(lat)*sin(lon));
  vec3 r=rotateQ(p);
  float sx=u_radius*2.0/u_width;float sy=u_radius*2.0/u_height;
  gl_Position=vec4(r.x*sx,r.y*sy,0.0,1.0);
  v_uv=uv;v_depth=r.z;v_status=a_status;v_id=float(id+1);
 }`;
 const fragment=`#version 300 es
 precision highp float;
 uniform highp int u_basePass;
 uniform float u_width;
 uniform float u_height;
 uniform float u_radius;
 uniform float u_selected;
 in vec2 v_uv;
 in float v_depth;
 in float v_status;
 flat in float v_id;
 out vec4 outColor;
 void main(){
  if(u_basePass==1){
   vec2 p=(gl_FragCoord.xy-vec2(u_width,u_height)*.5)/u_radius;
   float d=length(p);
   if(d>1.0)discard;
   vec3 c=mix(vec3(.20,.15,.18),vec3(.505,.31,.35),(1.0-smoothstep(.08,1.0,d)));
   c+=vec3(.03,.012,.018)*max(0.0,1.0-d);
   outColor=vec4(c,1.0);return;
  }
  if(v_depth<=0.0)discard;
  vec3 c=v_status>1.5?vec3(.82,.34,.40):(v_status>.5?vec3(1.0,.68,.0):vec3(.78,.86,.94));
  float alpha=v_status>.5?.96:.13;
  float edge=min(min(v_uv.x,1.0-v_uv.x),min(v_uv.y,1.0-v_uv.y));
  float aa=max(fwidth(edge),.001);
  float line=1.0-smoothstep(aa*.65,aa*1.65,edge);
  c=mix(c,vec3(.008,.012,.018),line*.96);
  float selected=step(abs(v_id-u_selected),.1)*step(0.0,u_selected);
  if(selected>.5){
   float border=1.0-smoothstep(aa*.8,aa*2.8,edge);
   c=mix(c,vec3(.15,.95,1.0),.92);
   c=mix(c,vec3(1.0),border*.9);
   alpha=1.0;
  }
  outColor=vec4(c,alpha);
 }`;
 const compile=(type,source)=>{const sh=gl.createShader(type);gl.shaderSource(sh,source);gl.compileShader(sh);if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(sh)||"Shader compile error");return sh};
 try{
  const vs=compile(gl.VERTEX_SHADER,vertex),fs=compile(gl.FRAGMENT_SHADER,fragment),program=gl.createProgram();
  gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program)||"Shader link error");
  const vao=gl.createVertexArray();gl.bindVertexArray(vao);
  const statusBuffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,statusBuffer);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(18000),gl.DYNAMIC_DRAW);
  const loc=gl.getAttribLocation(program,"a_status");
  gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,1,gl.FLOAT,false,0,0);gl.vertexAttribDivisor(loc,1);
  globeState.glProgram=program;globeState.glVao=vao;globeState.glStatusBuffer=statusBuffer;
  globeState.glUniforms={quat:gl.getUniformLocation(program,"u_quat"),radius:gl.getUniformLocation(program,"u_radius"),width:gl.getUniformLocation(program,"u_width"),height:gl.getUniformLocation(program,"u_height"),base:gl.getUniformLocation(program,"u_basePass"),selected:gl.getUniformLocation(program,"u_selected")};
  globeState.glStatusWallet=null;globeState.glStatusOwned=null;globeState.glStatusOccupied=null;
  gl.disable(gl.DEPTH_TEST);gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
  return true;
 }catch(error){console.error("WebGL2 globe initialization failed; using Canvas 2D",error);globeState.glError=error?.message||String(error);globeState.gl=null;return false}
}

function refreshGlobeGpuStatuses(){
 const owned=ownedIds,occupied=globeOccupiedIds;
 if(globeState.glStatusWallet===wallet&&globeState.glStatusOwned===owned&&globeState.glStatusOccupied===occupied&&globeState.glStatusOccupiedSize===occupied.size)return;
 const data=new Float32Array(18000);
 for(let id=1;id<=18000;id++){
  const previewOwned=!wallet&&(id===118||id===119||id===168||id===169);
  const previewOccupied=!wallet&&((id>=118&&id<=125)||(id>=168&&id<=175)||(id>=318&&id<=323));
  const isOccupied=wallet?occupied.has(id):previewOccupied;
  const isOwned=wallet?isOccupied&&owned.includes(id):previewOwned;
  data[id-1]=isOwned?2:isOccupied?1:0;
 }
 const gl=globeState.gl;gl.bindBuffer(gl.ARRAY_BUFFER,globeState.glStatusBuffer);gl.bufferSubData(gl.ARRAY_BUFFER,0,data);
 globeState.glStatusWallet=wallet;globeState.glStatusOwned=owned;globeState.glStatusOccupied=occupied;globeState.glStatusOccupiedSize=occupied.size;
}

function drawGlobeWebGL(){
 const gl=globeState.gl;if(!gl||!globeState.glProgram)return;
 const {width,height}=globeState;if(!width||!height)return;
 ensureGlobeRotation();refreshGlobeGpuStatuses();
 const q=globeState.rotation,u=globeState.glUniforms;
 const radius=Math.min(width,height)*.445*globeState.zoom;
 gl.viewport(0,0,globeState.canvas.width,globeState.canvas.height);
 gl.clearColor(.025,.035,.055,1);gl.clear(gl.COLOR_BUFFER_BIT);
 gl.useProgram(globeState.glProgram);gl.bindVertexArray(globeState.glVao);
 gl.uniform4f(u.quat,q[1],q[2],q[3],q[0]);gl.uniform1f(u.radius,radius);gl.uniform1f(u.width,width);gl.uniform1f(u.height,height);
 gl.uniform1f(u.selected,-1);gl.uniform1i(u.base,1);gl.drawArrays(gl.TRIANGLES,0,6);
 gl.uniform1i(u.base,0);gl.uniform1f(u.selected,globeState.selected?globeState.selected: -1);
 gl.drawArraysInstanced(gl.TRIANGLES,0,6,18000);
 $("globeZoomLabel").textContent="Zoom "+globeState.zoom.toFixed(1)+"×";
 $("globeSelectionLabel").textContent=globeState.selected?"Parcela #"+globeState.selected:"Ninguna parcela seleccionada";
}

function qNormalize(q){const n=Math.hypot(...q)||1;return q.map(v=>v/n)}

function qMultiply(a,b){return [a[0]*b[0]-a[1]*b[1]-a[2]*b[2]-a[3]*b[3],a[0]*b[1]+a[1]*b[0]+a[2]*b[3]-a[3]*b[2],a[0]*b[2]-a[1]*b[3]+a[2]*b[0]+a[3]*b[1],a[0]*b[3]+a[1]*b[2]-a[2]*b[1]+a[3]*b[0]]}

function qRotate(q,v){const p=[0,v[0],v[1],v[2]],c=[q[0],-q[1],-q[2],-q[3]],r=qMultiply(qMultiply(q,p),c);return [r[1],r[2],r[3]]}

function qFromTo(a,b){const d=Math.max(-1,Math.min(1,a[0]*b[0]+a[1]*b[1]+a[2]*b[2]));if(d<-.999999){let axis=Math.abs(a[0])<.8?[0,-a[2],a[1]]:[-a[2],0,a[0]];const n=Math.hypot(...axis)||1;return [0,axis[0]/n,axis[1]/n,axis[2]/n]}return qNormalize([1+d,a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]])}

function trackballVector(clientX,clientY){const c=globeState.canvas,rect=c.getBoundingClientRect(),radius=Math.max(40,Math.min(rect.width,rect.height)*.445*globeState.zoom),x=(clientX-rect.left-rect.width/2)/radius,y=-(clientY-rect.top-rect.height/2)/radius,d=x*x+y*y;if(d<=1)return [x,y,Math.sqrt(1-d)];const n=Math.sqrt(d);return [x/n,y/n,0]}

function ensureGlobeRotation(){if(!globeState.rotation){const cy=Math.cos(globeState.yaw/2),sy=Math.sin(globeState.yaw/2),cp=Math.cos(globeState.pitch/2),sp=Math.sin(globeState.pitch/2);globeState.rotation=qNormalize(qMultiply([cy,0,-sy,0],[cp,sp,0,0]));}}

initGlobe();

// Visible build marker: identifies the preview and the renderer actually active.
(function addPreviewBuildMarker(){
 const marker=document.createElement("div");
 marker.id="previewBuildMarker";
 marker.textContent="WEBGL2";
 marker.setAttribute("aria-label","Versión de la vista previa y motor gráfico activo");
 marker.style.cssText="position:absolute;z-index:20;top:46px;right:14px;display:inline-flex;align-items:center;padding:5px 8px;border:1px solid #456477;border-radius:99px;background:#071522ef;color:#c6dce8;font:9px/1.25 ui-monospace,SFMono-Regular,monospace;letter-spacing:.02em;pointer-events:none;white-space:nowrap;box-shadow:0 2px 8px #0005";
 const globeStage=document.querySelector("#page-combat .globeStage");
 if(!globeStage)return;
 globeStage.appendChild(marker);
 const update=()=>{marker.textContent=globeState.gl?"WEBGL2":"CANVAS 2D"};
 update();
 setTimeout(update,250);
})();
