/* Persistent, fail-closed journal for parcel purchase UserOperations. */
(function(){
 const KEY="wc.land-purchase-journal.v1",ACTIVE=new Set(["prepared","submitted","pending","unknown","reconciliation_required"]);
 function storage(){if(!window.localStorage)throw new Error("El almacenamiento persistente no está disponible; compra bloqueada.");return window.localStorage}
 function read(){try{const value=JSON.parse(storage().getItem(KEY)||"[]");if(!Array.isArray(value))throw Error("Formato de journal inválido.");return value}catch(error){throw new Error("No se pudo leer el registro persistente: "+error.message)}}
 function write(rows){storage().setItem(KEY,JSON.stringify(rows))}
 function scope(row,wallet,seasonId){return String(row.wallet).toLowerCase()===String(wallet).toLowerCase()&&Number(row.seasonId)===Number(seasonId)}
 function list(wallet,seasonId){return read().filter(row=>scope(row,wallet,seasonId))}
 function unresolved(wallet,seasonId){return list(wallet,seasonId).filter(row=>ACTIVE.has(row.status))}
 function create(input){
  if(!input||!/^0x[0-9a-fA-F]{40}$/.test(input.wallet||"")||!/^0x[0-9a-fA-F]{40}$/.test(input.saleAddress||"")||!Array.isArray(input.ids)||!input.ids.length||!input.price)throw new Error("Datos incompletos para registrar la compra.");
  if(unresolved(input.wallet,input.seasonId).length)throw new Error("Hay una compra anterior sin conciliar. No se permite reenviar.");
  const rows=read(),id=[input.wallet.toLowerCase(),input.seasonId,input.saleAddress.toLowerCase(),input.ids.join("-"),Date.now()].join(":");
  const row={id,wallet:input.wallet.toLowerCase(),seasonId:Number(input.seasonId),saleAddress:input.saleAddress.toLowerCase(),ids:input.ids.map(Number),price:String(input.price),status:"prepared",createdAt:Date.now(),updatedAt:Date.now(),userOpHash:null,transactionHash:null};
  rows.push(row);write(rows);return row;
 }
 function update(id,patch){const rows=read(),index=rows.findIndex(row=>row.id===id);if(index<0)throw new Error("No existe el registro de compra.");const next={...rows[index],...patch,id:rows[index].id,updatedAt:Date.now()};rows[index]=next;write(rows);return next}
 function get(id){return read().find(row=>row.id===id)||null}
 window.WC_LAND_PURCHASE_JOURNAL=Object.freeze({list,unresolved,create,update,get,activeStatuses:[...ACTIVE]});
})();