const GLOBE_TOTAL=18000;
const globeState={points:[],yaw:-0.48,pitch:0.18,zoom:1.12,selected:0,totalMinted:0,maxLands:GLOBE_TOTAL,drag:false,lastX:0,lastY:0,pointers:new Map(),pinchStartDistance:0,pinchStartZoom:1,canvas:null,ctx:null,width:0,height:0,raf:0};
function initGlobe(){
 const canvas=$("worldGlobe");if(!canvas)return;
 globeState.canvas=canvas;globeState.ctx=canvas.getContext("2d");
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
   canvas.setPointerCapture(e.pointerId);
   if(globeState.pointers.size===2){
    const pts=[...globeState.pointers.values()];
    globeState.pinchStartDistance=Math.hypot(pts[0].x-pts[1].x,pts[0].y-pts[1].y);
    globeState.pinchStartZoom=globeState.zoom;globeState.moved=true;globeState.drag=false;
    canvas.classList.remove("dragging");return;
   }
   if(globeState.pointers.size>2)return;
   globeState.drag=true;globeState.moved=false;globeState.downX=e.clientX;globeState.downY=e.clientY;
   globeState.lastX=e.clientX;globeState.lastY=e.clientY;canvas.classList.add("dragging");
  });
  canvas.addEventListener("pointermove",e=>{
   if(globeState.pointers.has(e.pointerId))globeState.pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
   if(globeState.pointers.size>=2){
    const pts=[...globeState.pointers.values()];
    const distance=Math.hypot(pts[0].x-pts[1].x,pts[0].y-pts[1].y);
    if(globeState.pinchStartDistance>0)setGlobeZoom(globeState.pinchStartZoom*distance/globeState.pinchStartDistance);
    return;
   }
   if(!globeState.drag)return;
   const dx=e.clientX-globeState.lastX,dy=e.clientY-globeState.lastY;
   if(Math.hypot(e.clientX-globeState.downX,e.clientY-globeState.downY)>5)globeState.moved=true;
   globeState.lastX=e.clientX;globeState.lastY=e.clientY;
   if(globeState.moved){
    const r=Math.min(canvas.clientWidth,canvas.clientHeight)*.43*globeState.zoom;
    globeState.yaw-=dx/Math.max(70,r);
    globeState.pitch=Math.max(-1.35,Math.min(1.35,globeState.pitch+dy/Math.max(70,r)));
    scheduleGlobeDraw();
   }
  });
  const stop=e=>{
   globeState.pointers.delete(e.pointerId);
   if(globeState.pointers.size>0){globeState.drag=false;canvas.classList.remove("dragging");return}
   if(!globeState.drag)return;
   const wasClick=!globeState.moved;
   globeState.drag=false;canvas.classList.remove("dragging");
   if(wasClick){
    const rect=canvas.getBoundingClientRect();
    const hit=hitGlobe(e.clientX-rect.left,e.clientY-rect.top);
    if(hit)selectGlobeLand(hit.id);
   }
  };
  canvas.addEventListener("pointerup",stop);canvas.addEventListener("pointercancel",e=>{globeState.pointers.delete(e.pointerId);globeState.drag=false;canvas.classList.remove("dragging")});
  canvas.addEventListener("wheel",e=>{e.preventDefault();setGlobeZoom(globeState.zoom*(e.deltaY<0?1.22:1/1.22))},{passive:false});
  $("globeZoomIn").addEventListener("click",()=>setGlobeZoom(globeState.zoom*1.35));
  $("globeZoomOut").addEventListener("click",()=>setGlobeZoom(globeState.zoom/1.35));
  $("globeReset").addEventListener("click",()=>{globeState.yaw=-.48;globeState.pitch=.18;globeState.zoom=1.12;drawGlobe()});
  $("closeTargetPanel").addEventListener("click",()=>{$("targetPanel").classList.add("is-hidden")});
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
 globeState.ctx.setTransform(dpr,0,0,dpr,0,0);drawGlobe();
}
function projectGlobe(p){
 const cy=Math.cos(globeState.yaw),sy=Math.sin(globeState.yaw),cp=Math.cos(globeState.pitch),sp=Math.sin(globeState.pitch);
 const x=p.x*cy-p.z*sy,z=p.x*sy+p.z*cy,y=p.y*cp-z*sp,depth=p.y*sp+z*cp;
 const r=Math.min(globeState.width,globeState.height)*.445*globeState.zoom;
 return {x:globeState.width/2+x*r,y:globeState.height/2-y*r,depth,r};
}
function scheduleGlobeDraw(){if(globeState.raf)return;globeState.raf=requestAnimationFrame(()=>{globeState.raf=0;drawGlobe()})}
function drawGlobe(){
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
 // Base planetaria menos roja y más translúcida para que las parcelas destaquen.
 glow.addColorStop(0,"#d9c4dfff");glow.addColorStop(.18,"#98718fff");glow.addColorStop(.48,"#604b70ff");glow.addColorStop(.78,"#342b50ff");glow.addColorStop(1,"#160f2bff");
 ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.fillStyle=glow;ctx.fill();
 ctx.save();ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.clip();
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
 const across=globeState.gridAcross,down=globeState.gridDown;
 const cyaw=Math.cos(globeState.yaw),syaw=Math.sin(globeState.yaw),cp=Math.cos(globeState.pitch),sp=Math.sin(globeState.pitch);
 const gridVertices=globeState.gridVertices.map(line=>line.map(p=>{
  const xx=p.x*cyaw-p.z*syaw,zz=p.x*syaw+p.z*cyaw,yy=p.y*cp-zz*sp,depth=p.y*sp+zz*cp;
  return {x:cx+xx*r,y:cy-yy*r,depth};
 }));
 // Casquetes polares como malla de la propia esfera. Cada celda se
 // proyecta con yaw/pitch y solo se pinta si mira hacia la cámara; así el
 // hielo gira con el planeta y nunca queda como una figura fija de pantalla.
 const drawPolarIce=(pole)=>{
  const latEdge=pole>0?globeState.gridLatMax:globeState.gridLatMin;
  const latPole=pole*Math.PI/2;
  const rings=10,segments=across;
  const projectIce=(lat,lon)=>{
   const c=Math.cos(lat),wx=c*Math.cos(lon),wz=c*Math.sin(lon),wy=Math.sin(lat);
   const xx=wx*cyaw-wz*syaw,zz=wx*syaw+wz*cyaw;
   const yy=wy*cp-zz*sp,depth=wy*sp+zz*cp;
   return {x:cx+xx*r,y:cy-yy*r,depth};
  };
  // Variación cromática y vetas glaciares para evitar un relleno plano.
  const noise=(n)=>{const v=Math.sin(n*127.1+311.7)*43758.5453;return v-Math.floor(v)};
  for(let ring=0;ring<rings;ring++){
   const a=latEdge+(latPole-latEdge)*ring/rings;
   const b=latEdge+(latPole-latEdge)*(ring+1)/rings;
   for(let col=0;col<segments;col++){
    const lon0=2*Math.PI*col/segments,lon1=2*Math.PI*(col+1)/segments;
    const p1=projectIce(a,lon0),p2=projectIce(a,lon1);
    const p3=projectIce(b,lon1),p4=projectIce(b,lon0);
    const depth=(p1.depth+p2.depth+p3.depth+p4.depth)/4;
    if(depth<=0)continue;
    ctx.beginPath();ctx.moveTo(p1.x,p1.y);ctx.lineTo(p2.x,p2.y);
    ctx.lineTo(p3.x,p3.y);ctx.lineTo(p4.x,p4.y);ctx.closePath();
    const variation=noise(ring*segments+col+pole*900);
    ctx.fillStyle=variation>.78?"#e9fbff":variation>.42?"#c9effa":"#a8ddeb";
    ctx.fill();
    ctx.strokeStyle="#78b8d0";ctx.globalAlpha=.12+variation*.10;ctx.lineWidth=.65;ctx.stroke();ctx.globalAlpha=1;
   }
  }
  // Estrías y grietas sinuosas proyectadas sobre la superficie esférica.
  ctx.save();ctx.lineCap="round";
  for(let k=0;k<115;k++){
   const lat0=latEdge+(latPole-latEdge)*(.08+noise(k+pole*301)*.84);
   const lon0=noise(k+1701)*Math.PI*2;
   const length=.025+noise(k+2701)*.12;
   ctx.beginPath();let visible=false;
   for(let j=0;j<=5;j++){
    const t=j/5,lat=lat0+(latPole-lat0)*t*.20;
    const lon=lon0+length*t+(noise(k*9+j+3801)-.5)*.018;
    const p=projectIce(lat,lon);
    if(p.depth<=0){visible=false;continue;}
    if(!visible){ctx.moveTo(p.x,p.y);visible=true;}else ctx.lineTo(p.x,p.y);
   }
   ctx.strokeStyle=k%4===0?"#ffffff":"#5daac8";
   ctx.globalAlpha=.12+noise(k+4901)*.20;ctx.lineWidth=.45+noise(k+5901)*.9;ctx.stroke();
  }
  ctx.restore();
  // Brillo sutil en el límite entre hielo y parcelas.
  const boundary=gridVertices[pole>0?down:0];
  ctx.beginPath();
  for(let i=0;i<boundary.length;i++){
   const p=boundary[i];if(i===0)ctx.moveTo(p.x,p.y);else ctx.lineTo(p.x,p.y);
  }
  ctx.strokeStyle="#f4fcffb8";ctx.lineWidth=Math.max(1,1.4*globeState.zoom/2);ctx.stroke();
 };
 drawPolarIce(1);
 drawPolarIce(-1);
 // Dibujar siempre las 18.000 parcelas. La optimización no debe omitir
 // parcelas visibles: se conserva el renderizado directo sin arrays temporales.
 const scale=Math.min(2.8,Math.sqrt(globeState.zoom));
 for(let pointIndex=0;pointIndex<points.length;pointIndex++){
  const p=points[pointIndex],row=p.row,col=p.col;
  const a=gridVertices[row][col],b=gridVertices[row][col+1],c=gridVertices[row+1][col+1],d=gridVertices[row+1][col];
  const depth=(a.depth+b.depth+c.depth+d.depth)/4;
  if(depth<=0)continue;
  const isSelected=p.id===globeState.selected;
  // On-chain status when connected; illustrative samples only in disconnected preview.
  const previewOwned=!wallet&&(p.id===118||p.id===119||p.id===168||p.id===169);
  const previewOccupied=!wallet&&((p.id>=118&&p.id<=125)||(p.id>=168&&p.id<=175)||(p.id>=318&&p.id<=323));
  const occupied=wallet?globeOccupiedIds.has(p.id):previewOccupied;
  const own=wallet?occupied&&ownedIds.includes(p.id):previewOwned;
  const color=own?"#ff2424":occupied?"#ffb000":"#dcecff";
  ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.lineTo(c.x,c.y);ctx.lineTo(d.x,d.y);ctx.closePath();
  ctx.globalAlpha=own ? .96 : occupied ? .90 : .12;ctx.fillStyle=color;ctx.fill();
  ctx.globalAlpha=1;ctx.strokeStyle="#000000";
  ctx.lineWidth=Math.max(.8,1.05*scale);ctx.stroke();
  if(isSelected){
   ctx.save();ctx.globalAlpha=1;ctx.shadowColor="#ffffff";ctx.shadowBlur=13;
   ctx.strokeStyle="#ffffff";ctx.lineWidth=Math.max(3.2,3.8*scale);ctx.stroke();
   ctx.shadowBlur=0;ctx.globalAlpha=.48;ctx.fillStyle="#ffffff";ctx.fill();
   ctx.globalAlpha=1;ctx.strokeStyle="#17232b";ctx.lineWidth=Math.max(1.2,1.5*scale);ctx.stroke();ctx.restore();
  }
 }
 // El hielo se pinta encima de la cuadrícula y oculta cualquier celda bajo los casquetes.
 drawPolarIce(1);
 drawPolarIce(-1);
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
   const cp=Math.cos(globeState.pitch),sp=Math.sin(globeState.pitch);
   const cy=Math.cos(globeState.yaw),yawSin=Math.sin(globeState.yaw);
   // Invertir exactamente las rotaciones aplicadas en projectGlobe().
   const cameraY=sy;
   const worldY=cameraY*cp+cameraDepth*sp;
   const cameraZ=-cameraY*sp+cameraDepth*cp;
   const worldX=sx*cy+cameraZ*yawSin;
   const worldZ=-sx*yawSin+cameraZ*cy;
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
function setGlobeZoom(z){
 const next=Math.max(.85,Math.min(7.0,z));
 if(Math.abs(next-globeState.zoom)<.001)return;
 globeState.zoom=next;drawGlobe();
}
async function selectGlobeLand(id){
 $("targetPanel").classList.remove("is-hidden");
 globeState.selected=id;drawGlobe();$("targetUpgradePanel").style.display="none";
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
  updateTargetBuyButton();
  if(occupied||own){
   $("targetHeader").style.display="";$("targetParcelInfo").style.display="";$("targetStats").style.display="";$("targetNotice").style.display="";
   setText("targetAccumulated","—");notice("targetNotice","Vista previa visual. Conectá tu billetera para consultar los datos reales.");
  }
  return;
 }
 try{
   const owner=await land.ownerOf(id).catch(()=>null);
  if(!owner){
   setText("targetLandState","Disponible");setText("targetStatus","Disponible");setText("targetAccumulated","0 "+tokenSymbol);
   updateTargetBuyButton();return;
  }
  const mine=owner.toLowerCase()===wallet.toLowerCase();
  const [pending,defenseAvailable,seasonState,combatPhase]=await Promise.all([
   production?production.pendingProduction(id):[0n,0n],
   progression?progression.defensePercentageOf(id):0n,
   manager.seasonState(seasonId),
   manager.currentSeasonPhase(seasonId)
  ]);
  const accumulated=pending[1]??pending.amount??0n;
  setText("targetLandState",mine?"Tuya":"Ocupada");
  setText("targetStatus",mine?"Tuya":"Ocupada");updateTargetBuyButton();
  $("targetHeader").style.display="";$("targetParcelInfo").style.display="";$("targetStats").style.display="";$("targetNotice").style.display="";
  setText("targetAccumulated",fmt(accumulated,tokenDecimals)+" "+tokenSymbol);
  setText("targetDefense",fmt(defenseAvailable,tokenDecimals)+"%");
  notice("targetNotice",mine?"Esta parcela pertenece a tu colonia.":combat?"Territorio ocupado. Solo está expuesta la producción que todavía no fue reclamada.":"El combate todavía no está configurado.",mine?"warn":combat?"good":"warn");
  if(mine&&progression){
   const level=Number(await progression.levelOf(id));const specialization=Number(await progression.specializationOf(id));
   const cost=ethers.parseUnits(String(10*Math.pow(2,level-1)),tokenDecimals);
   $("targetUpgradePanel").style.display=Number(seasonState)===2&&level<10?"":"none";
   $("landSpecialization").value=String(specialization);$("landSpecialization").disabled=level>1;
   setText("targetUpgradeCost","Nivel "+level+" → "+(level+1)+" · costo "+fmtExact(cost,tokenDecimals)+" CLY");
   setDisabled("upgradeLandBtn",level>=10||await token.freeBalanceOf(wallet)<cost);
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

initGlobe();
