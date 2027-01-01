"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),creator=require("./season-creator.js");
test("supports published duration presets and positive custom whole days",()=>{
 assert.deepEqual(creator.PRESET_DAYS,[5,10,15,30,365]);
 for(const days of [1,5,10,15,30,45,365,1000])assert.equal(creator.parseDurationDays(String(days)),BigInt(days));
});
test("rejects fractional, zero, negative, empty and uint64-overflow durations",()=>{
 for(const value of ["","0","-1","1.5","abc"])assert.throws(()=>creator.parseDurationDays(value));
 assert.throws(()=>creator.parseDurationDays("213503982334602"));
});
test("calculates exact non-overlapping start and three equal phases",()=>{
 const now=1_800_000_000n,day=86400n,s=creator.buildSchedule(now,now+10n*day,"5");
 assert.equal(s.startTime,now+10n*day);assert.equal(s.endTime-s.startTime,5n*day);
 assert.equal(s.phaseDurationSeconds,40n*3600n);assert.equal(s.phaseOneEnd,s.startTime+40n*3600n);assert.equal(s.phaseTwoEnd,s.startTime+80n*3600n);
});
test("uses the 24-hour preparation delay when the previous season already ended",()=>{
 const now=1_800_000_000n,s=creator.buildSchedule(now,now-100n,"15");
 assert.equal(s.startTime,now+86400n);assert.equal(s.phaseDurationSeconds,5n*86400n);
});
test("requires an explicit per-season presale duration, allowing zero to disable it",()=>{
 assert.equal(creator.parsePresaleDurationDays("0"),0n);
 assert.equal(creator.parsePresaleDurationDays("3"),3n*86400n);
 for(const value of ["","-1","1.5","abc"])assert.throws(()=>creator.parsePresaleDurationDays(value));
});
test("schedules presale after the preparation delay and after the previous season ends",()=>{
 const now=1_800_000_000n,day=86400n;
 const first=creator.buildSchedule(now,0n,"5",day,3n*day);
 assert.equal(first.presaleStartTime,now+day);
 assert.equal(first.startTime,now+4n*day);
 const next=creator.buildSchedule(now,now+10n*day,"5",day,3n*day);
 assert.equal(next.presaleStartTime,now+10n*day);
 assert.equal(next.startTime,now+13n*day);
});
test("supports long durations and rejects uint64 end-time overflow",()=>{
 const s=creator.buildSchedule(1_800_000_000n,0n,"365");
 assert.equal(s.totalDurationSeconds,365n*86400n);assert.equal(s.phaseDurationSeconds,121n*86400n+16n*3600n);
 assert.throws(()=>creator.buildSchedule(0xffffffffffffffffn-100n,0n,"5"));
});
