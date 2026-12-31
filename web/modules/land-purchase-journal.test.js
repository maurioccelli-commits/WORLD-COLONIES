"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs"),path=require("node:path");
const source=fs.readFileSync(path.join(__dirname,"land-purchase-journal.js"),"utf8");
function setup(storage){const data=storage||new Map(),localStorage={getItem:k=>data.has(k)?data.get(k):null,setItem:(k,v)=>data.set(k,v)},window={localStorage};vm.runInNewContext(source,{window,Date,Set,JSON,Error,String,Number,Array});return {journal:window.WC_LAND_PURCHASE_JOURNAL,data,window}}
const base={wallet:"0x"+"1".repeat(40),saleAddress:"0x"+"2".repeat(40),seasonId:7,ids:[1,2],price:"200"};
test("persists prepared record across reload",()=>{const a=setup(),r=a.journal.create(base),b=setup(a.data);assert.equal(b.journal.get(r.id).status,"prepared")});
test("blocks duplicate submission until resolved",()=>{const j=setup().journal,r=j.create(base);assert.throws(()=>j.create({...base,ids:[3]}),/sin conciliar/);j.update(r.id,{status:"pending",userOpHash:"0x"+"a".repeat(64)});assert.equal(j.unresolved(base.wallet,7).length,1);j.update(r.id,{status:"confirmed",transactionHash:"0x"+"b".repeat(64)});assert.equal(j.unresolved(base.wallet,7).length,0);assert.doesNotThrow(()=>j.create({...base,ids:[3]}))});
test("locks are scoped by wallet and season",()=>{const j=setup().journal;j.create(base);assert.equal(j.unresolved("0x"+"3".repeat(40),7).length,0);assert.equal(j.unresolved(base.wallet,8).length,0)});
test("fails closed when storage is unavailable",()=>{const window={};vm.runInNewContext(source,{window,Date,Set,JSON,Error,String,Number,Array});assert.throws(()=>window.WC_LAND_PURCHASE_JOURNAL.create(base),/almacenamiento persistente/)});

test("fails closed when persisted journal contains an unknown status",()=>{
 const a=setup(),r=a.journal.create(base);
 const row={...r,status:"mystery"};
 a.data.set("wc.land-purchase-journal.v1",JSON.stringify([row]));
 const b=setup(a.data);
 assert.throws(()=>b.journal.unresolved(base.wallet,7),/validar el registro persistente/);
 assert.throws(()=>b.journal.create({...base,ids:[3]}),/validar el registro persistente/);
});
test("rejects malformed JSON and invalid or oversized parcel batches",()=>{
 const a=setup();
 a.data.set("wc.land-purchase-journal.v1","{broken");
 assert.throws(()=>a.journal.list(base.wallet,7),/registro persistente/);
 const b=setup().journal;
 assert.throws(()=>b.create({...base,ids:[1,1]}),/inválidos/);
 assert.throws(()=>b.create({...base,ids:Array.from({length:101},(_,i)=>i+1)}),/inválidos/);
 assert.throws(()=>b.create({...base,price:"0"}),/inválidos/);
});
