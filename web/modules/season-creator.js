(function(root){
 "use strict";
 const DAY=86400n,MAX_UINT64=0xffffffffffffffffn,PRESET_DAYS=Object.freeze([5,10,15,30,365]);
 function parseDurationDays(value){
  const raw=String(value??"").trim();
  if(!/^\d+$/.test(raw))throw new Error("La duración debe ser un número entero de días.");
  const days=BigInt(raw);
  if(days<1n)throw new Error("La duración mínima es un día.");
  if(days>MAX_UINT64/DAY)throw new Error("La duración excede el calendario uint64 del contrato.");
  return days;
 }
 function parsePresaleDurationDays(value){
  const raw=String(value??"").trim();
  if(!/^\d+$/.test(raw))throw new Error("La duración de preventa debe indicarse en días enteros; 0 desactiva la preventa.");
  const days=BigInt(raw);
  if(days>MAX_UINT64/DAY)throw new Error("La duración de preventa excede el calendario uint64 del contrato.");
  return days*DAY;
 }
 function buildSchedule(nowTimestamp,previousEndTimestamp,durationValue,delaySeconds=86400n,presaleDurationSeconds=0n){
  const now=BigInt(nowTimestamp),delay=BigInt(delaySeconds),presale=BigInt(presaleDurationSeconds);
  if(now<0n||delay<0n||presale<0n)throw new Error("Timestamp o demora inválidos.");
  const days=parseDurationDays(durationValue);
  const startDelay=delay>presale?delay:presale;
  let start=now+startDelay;const previousEnd=BigInt(previousEndTimestamp||0);
  const previousStart=previousEnd+presale;
  if(previousStart>start)start=previousStart;
  const presaleStart=start-presale;
  if(start<=now||presaleStart<now)throw new Error("La preventa debe comenzar ahora o en el futuro y la temporada debe iniciar después.");
  const duration=days*DAY,end=start+duration;
  if(start>MAX_UINT64||end>MAX_UINT64)throw new Error("Las fechas exceden el calendario uint64 del contrato.");
  const phase=duration/3n;
  return Object.freeze({durationDays:days,startTime:start,endTime:end,presaleStartTime:presaleStart,presaleDurationSeconds:presale,phaseOneEnd:start+phase,phaseTwoEnd:start+phase*2n,phaseDurationSeconds:phase,totalDurationSeconds:duration});
 }
 root.WCSeasonCreator=Object.freeze({DAY,PRESET_DAYS,parseDurationDays,parsePresaleDurationDays,buildSchedule});
 if(typeof module!=="undefined"&&module.exports)module.exports=root.WCSeasonCreator;
})(typeof globalThis!=="undefined"?globalThis:this);
