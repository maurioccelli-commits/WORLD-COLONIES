(function(root){
 "use strict";
 const DAY=86400n,MAX_UINT64=0xffffffffffffffffn,PRESET_DAYS=Object.freeze([5,10,15,30]);
 function parseDurationDays(value){
  const raw=String(value??"").trim();
  if(!/^\\d+$/.test(raw))throw new Error("La duración debe ser un número entero de días.");
  const days=BigInt(raw);
  if(days<1n)throw new Error("La duración mínima es un día.");
  if(days>MAX_UINT64/DAY)throw new Error("La duración excede el calendario uint64 del contrato.");
  return days;
 }
 function buildSchedule(nowTimestamp,previousEndTimestamp,durationValue,delaySeconds=DAY,presaleDaysValue=0n){
  const now=BigInt(nowTimestamp),delay=BigInt(delaySeconds),presaleDays=BigInt(presaleDaysValue);
  if(now<0n||delay<0n)throw new Error("Timestamp o demora inválidos.");
  if(presaleDays<0n||presaleDays>30n)throw new Error("La preventa debe durar entre 0 y 30 días.");
  const days=parseDurationDays(durationValue);
  let start=now+delay;
  const previousEnd=BigInt(previousEndTimestamp||0);
  if(previousEnd>start)start=previousEnd+presaleDays*DAY;
  if(start<=now)throw new Error("El inicio debe quedar en el futuro.");
  const duration=days*DAY,end=start+duration,presaleStartTime=start-presaleDays*DAY;
  if(presaleStartTime<=now)throw new Error("El inicio de la preventa debe quedar en el futuro.");
  if(start>MAX_UINT64||end>MAX_UINT64)throw new Error("Las fechas exceden el calendario uint64 del contrato.");
  const phase=duration/3n;
  return Object.freeze({durationDays:days,presaleDays,presaleStartTime,startTime:start,endTime:end,phaseOneEnd:start+phase,phaseTwoEnd:start+phase*2n,phaseDurationSeconds:phase,totalDurationSeconds:duration});
 }
 root.WCSeasonCreator=Object.freeze({DAY,PRESET_DAYS,parseDurationDays,buildSchedule});
 if(typeof module!=="undefined"&&module.exports)module.exports=root.WCSeasonCreator;
})(typeof globalThis!=="undefined"?globalThis:this);
