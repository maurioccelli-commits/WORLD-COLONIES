(function(root){
 "use strict";
 const STATUS=Object.freeze({OK:"OK",DEGRADED:"DEGRADADO",FAIL:"FALLO",UNCONFIGURED:"SIN CONFIGURAR",UNCHECKED:"SIN COMPROBAR"});
 function classify(result){
  if(!result||result.configured===false)return STATUS.UNCONFIGURED;
  if(result.ok===true)return result.degraded?STATUS.DEGRADED:STATUS.OK;
  if(result.ok===false)return STATUS.FAIL;
  return STATUS.UNCHECKED;
 }
 function summarize(records){
  const values=Object.values(records||{}).map(x=>x.status);
  if(!values.length)return STATUS.UNCHECKED;
  if(values.includes(STATUS.FAIL))return STATUS.FAIL;
  if(values.includes(STATUS.DEGRADED))return STATUS.DEGRADED;
  if(values.length&&values.every(x=>x===STATUS.OK))return STATUS.OK;
  if(values.every(x=>x===STATUS.UNCONFIGURED))return STATUS.UNCONFIGURED;
  if(values.includes(STATUS.OK)&&values.includes(STATUS.UNCONFIGURED))return STATUS.DEGRADED;
  return STATUS.UNCHECKED;
 }
 root.WCAdminHealth={STATUS,classify,summarize};
 if(typeof module!=="undefined"&&module.exports)module.exports=root.WCAdminHealth;
})(typeof globalThis!=="undefined"?globalThis:this);
