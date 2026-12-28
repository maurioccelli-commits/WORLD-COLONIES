"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const source=fs.readFileSync(require.resolve("./combat.js"),"utf8");
const context={};
vm.runInNewContext(source+"\nthis.combatAttackAvailability=combatAttackAvailability;this.combatPhaseEnabled=combatPhaseEnabled;",context);
const availability=context.combatAttackAvailability;
test("attack availability is derived from the player's avatar count, not a fixed cap",()=>{
 const one=availability(0n,1n);
 assert.equal(one.capacity,1n);
 assert.equal(one.remaining,1n);
 assert.equal(one.exhausted,false);
 const six=availability(3n,6n);
 assert.equal(six.capacity,6n);
 assert.equal(six.remaining,3n);
 assert.equal(six.exhausted,false);
 const exhausted=availability(6n,6n);
 assert.equal(exhausted.remaining,0n);
 assert.equal(exhausted.exhausted,true);
 const over=availability(8n,6n);
 assert.equal(over.remaining,0n);
 assert.equal(over.exhausted,true);
 assert.match(source,/combatAttackAvailability\(effectiveUsed,avatarCount\)/);
 assert.match(source,/attackAvailability\.remaining/);
 assert.match(source,/attackAvailability\.exhausted/);
 assert.doesNotMatch(source,/Number\(used\)\s*>=\s*5/);
 assert.doesNotMatch(source,/5-Number\(used\)/);
});

test("combat actions are enabled in conflict and total-war phases only",()=>{
 assert.equal(context.combatPhaseEnabled(1),false);
 assert.equal(context.combatPhaseEnabled(2),true);
 assert.equal(context.combatPhaseEnabled(3),true);
 assert.equal(context.combatPhaseEnabled(4),false);
 const globe=fs.readFileSync(require.resolve("./globe.js"),"utf8");
 assert.match(globe,/manager\.currentSeasonPhase\(seasonId\)/);
 assert.match(globe,/const attackPhase=Number\(combatPhase\)===2\|\|Number\(combatPhase\)===3/);
});
test("combat ABI uses uint256 for attacksUsedInWindow and omits removed fixed cap getter",()=>{
 const core=fs.readFileSync(require.resolve("./core.js"),"utf8");
 assert.match(core,/attacksUsedInWindow\(address\) view returns\(uint256\)/);
 assert.doesNotMatch(core,/MAX_ATTACKS_PER_WINDOW/);
});
