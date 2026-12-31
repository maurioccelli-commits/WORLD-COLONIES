/* Persistent, fail-closed journal for parcel purchase UserOperations. */
(function(){
 const KEY="wc.land-purchase-journal.v1",ACTIVE=new Set(["prepared","submitted","pending","unknown","reconciliation_required"]);
 const TERMINAL=new Set(["confirmed","failed"]),STATUSES=new Set([...ACTIVE,...TERMINAL]);
 const HASH=/^0x[0-9a-fA-F]{64}$/,ADDRESS=/^0x[0-9a-fA-F]{40}$/;
 function storage(){if(!window.localStorage)throw new Error("El almacenamiento persistente no está disponible; compra bloqueada.");return window.localStorage}
 function validRow(row){
  if(!row||typeof row!=="object"||typeof row.id!=="string"||!row.id||
     !ADDRESS.test(row.wallet||"")||!ADDRESS.test(row.saleAddress||"")||
     !Number.isSafeInteger(row.seasonId)||row.seasonId<0||
     !Array.isArray(row.ids)||row.ids.length>100||
     row.ids.some(id=>!Number.isSafeInteger(id)||id<1)||
     new Set(row.ids).size!==row.ids.length||
     (row.autoAssign===true
       ? !Number.isSafeInteger(row.quantity)||row.quantity<1||row.quantity>100||(row.ids.length!==0&&row.ids.length!==row.quantity)
       : row.ids.length<1)||
     typeof row.price!=="string"||!/^\d+$/.test(row.price)||/^0+$/.test(row.price)||
     !STATUSES.has(row.status)||
     !Number.isFinite(row.createdAt)||!Number.isFinite(row.updatedAt)||
     (row.userOpHash!==null&&!HASH.test(row.userOpHash||""))||
     (row.transactionHash!==null&&!HASH.test(row.transactionHash||""))) {
   throw new Error("El registro persistente contiene datos inválidos; compra bloqueada.");
  }
 }
 function read(){
  try{
   const value=JSON.parse(storage().getItem(KEY)||"[]");
   if(!Array.isArray(value))throw Error("Formato de journal inválido.");
   value.forEach(validRow);
   return value;
  }catch(error){throw new Error("No se pudo leer o validar el registro persistente: "+error.message)}
 }
 function write(rows){rows.forEach(validRow);storage().setItem(KEY,JSON.stringify(rows))}
 function scope(row,wallet,seasonId){return String(row.wallet).toLowerCase()===String(wallet).toLowerCase()&&Number(row.seasonId)===Number(seasonId)}
 function list(wallet,seasonId){return read().filter(row=>scope(row,wallet,seasonId))}
 function unresolved(wallet,seasonId){return list(wallet,seasonId).filter(row=>ACTIVE.has(row.status))}
 function create(input){
  if(!input||!ADDRESS.test(input.wallet||"")||!ADDRESS.test(input.saleAddress||"")||
     !Number.isSafeInteger(Number(input.seasonId))||Number(input.seasonId)<0||
     !Array.isArray(input.ids)||input.ids.length>100||
     input.ids.some(id=>!Number.isSafeInteger(id)||id<1)||new Set(input.ids).size!==input.ids.length||
     (input.autoAssign===true
       ? !Number.isSafeInteger(Number(input.quantity))||Number(input.quantity)<1||Number(input.quantity)>100||(input.ids.length!==0&&input.ids.length!==Number(input.quantity))
       : input.ids.length<1)||
     typeof input.price!=="string"||!/^[0-9]+$/.test(input.price)||/^0+$/.test(input.price))
   throw new Error("Datos incompletos o inválidos para registrar la compra.");
  if(unresolved(input.wallet,input.seasonId).length)throw new Error("Hay una compra anterior sin conciliar. No se permite reenviar.");
  const rows=read(),id=[input.wallet.toLowerCase(),input.seasonId,input.saleAddress.toLowerCase(),input.ids.join("-"),Date.now()].join(":");
  const row={id,wallet:input.wallet.toLowerCase(),seasonId:Number(input.seasonId),saleAddress:input.saleAddress.toLowerCase(),ids:input.ids.map(Number),autoAssign:input.autoAssign===true,quantity:input.autoAssign===true?Number(input.quantity):input.ids.length,price:String(input.price),status:"prepared",createdAt:Date.now(),updatedAt:Date.now(),userOpHash:null,transactionHash:null};
  rows.push(row);write(rows);return row;
 }
 function update(id,patch){
  const rows=read(),index=rows.findIndex(row=>row.id===id);
  if(index<0)throw new Error("No existe el registro de compra.");
  const next={...rows[index],...patch,id:rows[index].id,updatedAt:Date.now()};
  validRow(next);rows[index]=next;write(rows);return next;
 }
 function get(id){return read().find(row=>row.id===id)||null}
 window.WC_LAND_PURCHASE_JOURNAL=Object.freeze({list,unresolved,create,update,get,activeStatuses:[...ACTIVE]});
})();