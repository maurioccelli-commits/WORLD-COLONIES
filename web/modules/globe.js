const GLOBE_TOTAL=18000;
const globeState={points:[],yaw:-0.48,pitch:0.18,zoom:1,selected:0,totalMinted:0,maxLands:GLOBE_TOTAL,drag:false,lastX:0,lastY:0,pointers:new Map(),pinchStartDistance:0,pinchStartZoom:1,canvas:null,ctx:null,width:0,height:0,raf:0};
function initGlobe(){
 const canvas=$("worldGlobe");if(!canvas)return;
 globeState.canvas=canvas;globeState.ctx=canvas.getContext("2d");
 if(!globeState.points.length){
  const across=50,down=60;
  const cubeSphere=(x,y,z)=>{
   const xx=x*Math.sqrt(Math.max(0,1-y*y/2-z*z/2+y*y*z*z/3));
   const yy=y*Math.sqrt(Math.max(0,1-z*z/2-x*x/2+z*z*x*x/3));
   const zz=z*Math.sqrt(Math.max(0,1-x*x/2-y*y/2+x*x*y*y/3));
   const len=Math.hypot(xx,yy,zz)||1;return {x:xx/len,y:yy/len,z:zz/len};
  };
  const faces=[
   (u,v)=>cubeSphere(1,v,-u),(u,v)=>cubeSphere(-1,v,u),
   (u,v)=>cubeSphere(u,1,-v),(u,v)=>cubeSphere(u,-1,v),
   (u,v)=>cubeSphere(u,v,1),(u,v)=>cubeSphere(-u,v,-1)
  ];
  globeState.cubeFaces=faces;globeState.cubeAcross=across;globeState.cubeDown=down;
  for(let face=0;face<6;face++)for(let row=0;row<down;row++)for(let col=0;col<across;col++){
   const p=faces[face](-1+(col+.5)*2/across,1-(row+.5)*2/down);
   globeState.points.push({...p,id:face*across*down+row*across+col+1,face,row,col});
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
  $("globeReset").addEventListener("click",()=>{globeState.yaw=-.48;globeState.pitch=.18;globeState.zoom=1;drawGlobe()});
  window.addEventListener("resize",resizeGlobe);
 }
 drawGlobe();
}
function resizeGlobe(){
 const c=globeState.canvas;if(!c)return;
 const rect=c.getBoundingClientRect(),dpr=Math.min(window.devicePixelRatio||1,1.35);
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
 glow.addColorStop(0,"#f2c4e9");glow.addColorStop(.18,"#c66b9e");glow.addColorStop(.48,"#85406f");glow.addColorStop(.78,"#49284f");glow.addColorStop(1,"#160f2b");
 ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.fillStyle=glow;ctx.fill();
 ctx.save();ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.clip();
 // Textura planetaria: mares oscuros, relieve mineral, cráteres y vetas bajo la cuadrícula.
 const terrainSeed=(n)=>{const v=Math.sin(n*127.1+311.7)*43758.5453;return v-Math.floor(v)};
 for(let n=0;n<190;n++){
  const a=terrainSeed(n+4)*Math.PI*2,rad=Math.sqrt(terrainSeed(n+91))*.94*r;
  const tx=cx+Math.cos(a)*rad,ty=cy+Math.sin(a)*rad*.82,sz=2+terrainSeed(n+207)*Math.max(3,r*.055);
  ctx.beginPath();ctx.ellipse(tx,ty,sz*1.45,sz*.72,a,0,Math.PI*2);
  ctx.fillStyle=n%4===0?"#f2a4cb18":n%4===1?"#160d241c":"#e7c3df12";ctx.fill();
  ctx.strokeStyle="#f7c4df12";ctx.lineWidth=.7;ctx.stroke();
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
 const dots=[],across=globeState.cubeAcross,down=globeState.cubeDown;
 const cyaw=Math.cos(globeState.yaw),syaw=Math.sin(globeState.yaw),cp=Math.cos(globeState.pitch),sp=Math.sin(globeState.pitch);
 const faceVertices=[];
 for(let face=0;face<6;face++){
  const verts=new Array((down+1)*(across+1)),fn=globeState.cubeFaces[face];
  for(let row=0;row<=down;row++)for(let col=0;col<=across;col++){
   const p=fn(-1+col*2/across,1-row*2/down);
   const xx=p.x*cyaw-p.z*syaw,zz=p.x*syaw+p.z*cyaw,yy=p.y*cp-zz*sp,depth=p.y*sp+zz*cp;
   verts[row*(across+1)+col]={x:cx+xx*r,y:cy-yy*r,depth};
  }
  faceVertices.push(verts);
 }
 const stride=globeState.drag?2:1;
 for(let pointIndex=0;pointIndex<points.length;pointIndex+=stride){const p=points[pointIndex];
  const v=faceVertices[p.face],i=p.row*(across+1)+p.col;
  const depth=(v[i].depth+v[i+1].depth+v[i+across+2].depth+v[i+across+1].depth)/4;
  if(depth>0)dots.push({...p,depth});
 }
 dots.sort((a,b)=>a.depth-b.depth);
 const scale=Math.min(2.8,Math.sqrt(globeState.zoom));
 for(const p of dots){
  const isSelected=p.id===globeState.selected;
  // On-chain status when connected; illustrative samples only in disconnected preview.
  const previewOwned=!wallet&&(p.id===118||p.id===119||p.id===168||p.id===169);
  const previewOccupied=!wallet&&((p.id>=118&&p.id<=125)||(p.id>=168&&p.id<=175)||(p.id>=318&&p.id<=323));
  const occupied=wallet?globeOccupiedIds.has(p.id):previewOccupied;
  const own=wallet?occupied&&ownedIds.includes(p.id):previewOwned;
  let color=own?"#ff2424":occupied?"#ffb000":"#dcecff";
  const v=faceVertices[p.face],i=p.row*(across+1)+p.col;
  const a=v[i],b=v[i+1],c=v[i+across+2],d=v[i+across+1];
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
 ctx.restore();ctx.globalAlpha=1;
 ctx.strokeStyle="#f6b5dcaa";ctx.lineWidth=1.4;ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.stroke();
 const atmosphere=ctx.createRadialGradient(cx,cy,r*.92,cx,cy,r*1.16);
 atmosphere.addColorStop(0,"#f16bb500");atmosphere.addColorStop(.72,"#e55aa522");atmosphere.addColorStop(1,"#c84bce77");
 ctx.fillStyle=atmosphere;ctx.beginPath();ctx.arc(cx,cy,r*1.08,0,Math.PI*2);ctx.fill();
 $("globeZoomLabel").textContent="Zoom "+globeState.zoom.toFixed(1)+"×";
 $("globeSelectionLabel").textContent=globeState.selected?"Parcela #"+globeState.selected:"Ninguna parcela seleccionada";
}
function hitGlobe(x,y){
 let best=null,bestD=Infinity;
 const limit=Math.max(8,10*Math.min(2.2,Math.sqrt(globeState.zoom)));
 for(const p of globeState.points){
  const q=projectGlobe(p);if(q.depth<=0)continue;
  const d=Math.hypot(q.x-x,q.y-y);
  if(d<bestD&&d<limit){bestD=d;best=p}
 }
 return best;
}
function setGlobeZoom(z){
 const next=Math.max(.85,Math.min(5.5,z));
 if(Math.abs(next-globeState.zoom)<.001)return;
 globeState.zoom=next;drawGlobe();
}
async function selectGlobeLand(id){
 globeState.selected=id;drawGlobe();$("targetUpgradePanel").style.display="none";
 setText("targetTitle","#"+id);setText("targetDefense","—");setText("targetAccumulated","—");setText("targetLandState","—");setText("targetStatus","Consultando");
 notice("targetNotice","Consultando datos de la parcela…");
 $("targetAttackBtn").disabled=true;$("targetAttackBtn").style.display="none";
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
  const [pending,defenseReserve,ownerParcelCount,defenseCap]=await Promise.all([production?production.pendingProduction(id):[0n,0n],token.activeDefenseReserveOf(owner),land.landCountOf(owner),progression?progression.defenseCapOf(id):ethers.parseUnits("100",18)]);
  const accumulated=pending[1]??pending.amount??0n;
  const rawDefense=ownerParcelCount>0n?defenseReserve/ownerParcelCount:0n;
  const defenseAvailable=rawDefense>defenseCap?defenseCap:rawDefense;
  setText("targetLandState",mine?"Tuya":"Ocupada");
  setText("targetStatus",mine?"Tuya":"Ocupada");updateTargetBuyButton();
  $("targetHeader").style.display="";$("targetParcelInfo").style.display="";$("targetStats").style.display="";$("targetNotice").style.display="";
  setText("targetAccumulated",fmt(accumulated,tokenDecimals)+" "+tokenSymbol);
  setText("targetDefense",fmt(defenseAvailable,tokenDecimals)+"%");
  notice("targetNotice",mine?"Esta parcela pertenece a tu colonia.":combat?"Territorio ocupado. Podés iniciar un ataque.":"El combate todavía no está configurado.",mine?"warn":combat?"good":"warn");
  const phase=Number(await manager.seasonState(seasonId));
  if(mine&&progression){
   const level=Number(await progression.levelOf(id));const specialization=Number(await progression.specializationOf(id));
   const cost=ethers.parseUnits(String(10*Math.pow(2,level-1)),tokenDecimals);
   $("targetUpgradePanel").style.display=phase===2&&level<5?"":"none";
   $("landSpecialization").value=String(specialization);$("landSpecialization").disabled=level>1;
   setText("targetUpgradeCost","Nivel "+level+" → "+(level+1)+" · costo "+fmtExact(cost,tokenDecimals)+" CLY");
   setDisabled("upgradeLandBtn",level>=5||await token.freeBalanceOf(wallet)<cost);
  }else $("targetUpgradePanel").style.display="none";
  const used=combat?Number(await combat.attacksUsedInWindow(wallet)):5;
  const activeAttack=combat?await token.activeAttackReserveOf(wallet):0n;
  const canAttack=!mine&&!!combat&&phase===2&&used<5&&activeAttack>0n&&accumulated>0n;
  setDisabled("targetAttackBtn",!canAttack);$("targetAttackBtn").style.display=canAttack?"":"none";
  if(!mine&&combat&&!canAttack)notice("targetNotice",accumulated===0n?"Esta parcela no tiene producción disponible para robar.":phase!==2?"Los ataques no están habilitados en esta fase.":used>=5?"Ya utilizaste tus cinco ataques de esta ventana.":activeAttack===0n?"Primero asigná CLY a la reserva de ataque; quedarán bloqueados durante 6 horas.":"No se puede atacar en este momento.","warn");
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

window.addEventListener("online",()=>{
 refreshCoordinator.invalidate();
 if(wallet&&manager)refreshAll().catch(e=>log("Reconexión: "+(e.message||String(e))));
 refreshLiveViews().catch(e=>log("Datos públicos: "+(e.message||String(e))));
});
document.addEventListener("visibilitychange",()=>{
 if(document.visibilityState!=="visible")return;
 refreshCoordinator.invalidate();
 if(wallet&&manager)refreshAll().catch(e=>log("Reanudación: "+(e.message||String(e))));
 refreshLiveViews().catch(e=>log("Datos públicos: "+(e.message||String(e))));
});
function reconnectAfterWalletEvent(reason){
 walletSessionEpoch+=1;
 refreshCoordinator.invalidate();
 clearTimeout(walletReconnectTimer);
 if(walletConnectionInProgress)return;
 walletReconnectTimer=setTimeout(()=>{
  log("La billetera cambió ("+reason+"). Actualizando la conexión automáticamente…");
  connectWallet().catch(e=>log("No se pudo recuperar la conexión: "+(e.message||String(e))));
 },500);
}
if(window.ethereum&&typeof window.ethereum.on==="function"){
 window.ethereum.on("accountsChanged",accounts=>{
  if(!Array.isArray(accounts)||accounts.length===0){
   walletSessionEpoch+=1;
   refreshCoordinator.invalidate();clearTimeout(walletReconnectTimer);
   wallet=null;signer=null;manager=null;land=null;sale=null;token=null;production=null;combat=null;ranking=null;wld=null;
   clearInterval(refreshTimer);clearInterval(liveRefreshTimer);
   setText("walletState","Billetera desconectada");$("connectBtn").textContent="Conectar billetera";
   return;
  }
  reconnectAfterWalletEvent("cambio de cuenta");
 });
 window.ethereum.on("chainChanged",()=>reconnectAfterWalletEvent("cambio de red"));
}
initGlobe();
initPublicLive().catch(()=>{});
liveRefreshTimer=setInterval(()=>{if(!refreshAllInFlight&&!landPurchaseInFlight&&!avatarPurchaseInFlight)refreshPublicLiveViews().catch(()=>{});},15000);
// Wallet account/network changes are handled in place; no page reload is required.
