(function(root){
 "use strict";
 const MODULES=Object.freeze([{"key":"rpc","label":"Conectividad RPC"},{"key":"wallet","label":"Billetera y sesión"},{"key":"tokens","label":"Economía y tokens"},{"key":"admin","label":"Seguridad administrativa"},{"key":"players","label":"Registro de jugadores"},{"key":"adminAssets","label":"Concesiones administrativas"},{"key":"season","label":"Temporadas"},{"key":"parcels","label":"Parcelas y ventas"},{"key":"avatars","label":"Avatares"},{"key":"production","label":"Producción"},{"key":"refresh","label":"Actualización de datos"},{"key":"globe","label":"Globo y mapa"},{"key":"attacks","label":"Ataques y defensa"},{"key":"consumables","label":"Consumibles de combate"},{"key":"ranking","label":"Ranking"},{"key":"finalization","label":"Cierre de temporada"},{"key":"rewards","label":"Consulta de recompensas"},{"key":"prizes","label":"Premios"}]);
 const STATUS=Object.freeze({OK:"OK",DEGRADED:"DEGRADADO",FAIL:"FALLO",UNCONFIGURED:"SIN CONFIGURAR",UNCHECKED:"SIN COMPROBAR"});
 function classify(result){
  if(!result||result.configured===false)return STATUS.UNCONFIGURED;
  if(result.ok===true)return result.degraded?STATUS.DEGRADED:STATUS.OK;
  if(result.ok===false)return STATUS.FAIL;
  return STATUS.UNCHECKED;
 }
 function summarize(records,requiredKeys){
  const values=Array.isArray(requiredKeys)?requiredKeys.map(key=>records&&records[key]?records[key].status:STATUS.UNCHECKED):Object.values(records||{}).map(x=>x.status);
  if(!values.length)return STATUS.UNCHECKED;
  if(values.includes(STATUS.FAIL))return STATUS.FAIL;
  if(values.includes(STATUS.DEGRADED))return STATUS.DEGRADED;
  if(values.length&&values.every(x=>x===STATUS.OK))return STATUS.OK;
  if(values.every(x=>x===STATUS.UNCONFIGURED))return STATUS.UNCONFIGURED;
  if(values.includes(STATUS.OK)&&values.includes(STATUS.UNCONFIGURED))return STATUS.DEGRADED;
  return STATUS.UNCHECKED;
 }
 root.WCAdminHealth={STATUS,MODULES,classify,summarize};
 if(typeof module!=="undefined"&&module.exports)module.exports=root.WCAdminHealth;
})(typeof globalThis!=="undefined"?globalThis:this);
