"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const source=fs.readFileSync(require.resolve("./phase-hud.js"),"utf8");
const context={setInterval:()=>1,clearInterval:()=>{},Date,Math};
vm.createContext(context);
vm.runInContext(source,context);

test("phase permissions match the approved presale and three-phase action matrix",()=>{
 const cases=[
  ["presale",context.phasePermissionsFor(0,true),[true,false,false,false]],
  ["phase 1",context.phasePermissionsFor(1),[true,true,true,false]],
  ["phase 2",context.phasePermissionsFor(2),[true,true,true,true]],
  ["phase 3",context.phasePermissionsFor(3),[true,false,true,true]],
  ["ended",context.phasePermissionsFor(4),[false,false,false,false]]
 ];
 for(const [name,items,expected] of cases){
  assert.deepEqual(Array.from(items,item=>item.allowed),expected,name);
  assert.deepEqual(Array.from(items,item=>item.label),["Compra de parcelas","Cobro de producción","Mejoras","Ataques"],name);
 }
});

test("phase HUD includes live countdowns and a separate contract sale status",()=>{
 assert.match(source,/phaseNextCountdown/);
 assert.match(source,/phaseEndCountdown/);
 assert.match(source,/isLandSalesWindowOpen/);
 assert.match(source,/salePaused/);
});
