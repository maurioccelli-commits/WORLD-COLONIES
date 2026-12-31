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
test("accepts a per-season presale plus setup delay instead of fixing the presale length",()=>{
 const now=1_800_000_000n,customPresale=12n*3600n,setup=6n*3600n;
 const s=creator.buildSchedule(now,0n,"3",customPresale+setup);
 assert.equal(s.startTime,now+customPresale+setup);
 assert.equal(s.endTime-s.startTime,3n*86400n);
});
test("uses the 24-hour preparation delay when the previous season already ended",()=>{
 const now=1_800_000_000n,s=creator.buildSchedule(now,now-100n,"15");
 assert.equal(s.startTime,now+86400n);assert.equal(s.phaseDurationSeconds,5n*86400n);
});
test("supports long durations and rejects uint64 end-time overflow",()=>{
 const s=creator.buildSchedule(1_800_000_000n,0n,"365");
 assert.equal(s.totalDurationSeconds,365n*86400n);assert.equal(s.phaseDurationSeconds,121n*86400n+16n*3600n);
 assert.throws(()=>creator.buildSchedule(0xffffffffffffffffn-100n,0n,"5"));
});
