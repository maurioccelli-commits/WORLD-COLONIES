"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const path=require("node:path");

function makeJournal(){
 const values=new Map();
 const localStorage={
  getItem:key=>values.has(key)?values.get(key):null,
  setItem:(key,value)=>values.set(key,String(value))
 };
 const context={window:{localStorage}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,"land-purchase-journal.js"),"utf8"),context);
 return context.window.WC_LAND_PURCHASE_JOURNAL;
}

const wallet="0x0000000000000000000000000000000000000001";
const saleAddress="0x0000000000000000000000000000000000000002";
const txHash="0x"+"a".repeat(64);

test("automatic contract-assigned batches can be journaled before IDs are known and reconciled later",()=>{
 const journal=makeJournal();
 const row=journal.create({wallet,seasonId:1,saleAddress,ids:[],autoAssign:true,quantity:3,price:"900"});
 assert.equal(row.autoAssign,true);
 assert.equal(row.quantity,3);
 assert.deepEqual(Array.from(row.ids),[]);
 assert.equal(journal.unresolved(wallet,1).length,1);
 assert.throws(()=>journal.create({wallet,seasonId:1,saleAddress,ids:[5],price:"300"}),/compra anterior sin conciliar/);
 const confirmed=journal.update(row.id,{ids:[1,2,3],status:"confirmed",transactionHash:txHash});
 assert.deepEqual(Array.from(confirmed.ids),[1,2,3]);
 assert.equal(journal.unresolved(wallet,1).length,0);
});

test("map purchases keep their selected ID and legacy journal rows remain valid",()=>{
 const journal=makeJournal();
 const row=journal.create({wallet,seasonId:2,saleAddress,ids:[7],price:"300"});
 assert.equal(row.autoAssign,false);
 assert.equal(row.quantity,1);
 assert.deepEqual(Array.from(row.ids),[7]);
 assert.equal(journal.get(row.id).ids[0],7);
});

test("automatic batches reject zero, oversized or inconsistent quantities",()=>{
 const journal=makeJournal();
 for(const quantity of [0,101,1.5]){
  assert.throws(()=>journal.create({wallet,seasonId:1,saleAddress,ids:[],autoAssign:true,quantity,price:"300"}));
 }
 assert.throws(()=>journal.create({wallet,seasonId:1,saleAddress,ids:[1],autoAssign:true,quantity:2,price:"300"}));
});

test("automatic purchase journal accepts a full 100-parcel lot",()=>{
 const journal=makeJournal();
 const row=journal.create({wallet,seasonId:3,saleAddress,ids:[],autoAssign:true,quantity:100,price:"30000"});
 assert.equal(row.quantity,100);
 assert.deepEqual(Array.from(row.ids),[]);
});
