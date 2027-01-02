"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const health=require("./admin-health.js");
test("health status distinguishes successful, degraded, failed and missing modules",()=>{
 assert.equal(health.classify({ok:true}),health.STATUS.OK);
 assert.equal(health.classify({ok:true,degraded:true}),health.STATUS.DEGRADED);
 assert.equal(health.classify({ok:false}),health.STATUS.FAIL);
 assert.equal(health.classify({configured:false}),health.STATUS.UNCONFIGURED);
 assert.equal(health.classify({}),health.STATUS.UNCHECKED);
});
test("overall status prioritizes failures and does not call missing modules healthy",()=>{
 assert.equal(health.summarize({a:{status:"OK"},b:{status:"FALLO"}}),health.STATUS.FAIL);
 assert.equal(health.summarize({a:{status:"OK"},b:{status:"DEGRADADO"}}),health.STATUS.DEGRADED);
 assert.equal(health.summarize({a:{status:"OK"},b:{status:"OK"}}),health.STATUS.OK);
 assert.equal(health.summarize({a:{status:"SIN CONFIGURAR"}}),health.STATUS.UNCONFIGURED);
 assert.equal(health.summarize({a:{status:"OK"},b:{status:"SIN CONFIGURAR"}}),health.STATUS.DEGRADED);
 assert.equal(health.summarize({a:{status:"SIN COMPROBAR"}}),health.STATUS.UNCHECKED);
 assert.equal(health.summarize({}),health.STATUS.UNCHECKED);
});

test("administrative health dashboard covers every player-facing and operational module",()=>{
 const keys=health.MODULES.map(item=>item.key);
 assert.equal(new Set(keys).size,keys.length,"module keys must be unique");
 for(const key of ["rpc","wallet","tokens","players","adminAssets","season","parcels","avatars","production","refresh","globe","attacks","consumables","ranking","finalization","rewards","prizes"]) {
  assert.ok(keys.includes(key),"missing health indicator for "+key);
 }
});

test("season creation UI has no implicit duration, prices or fixed token identity",()=>{
 const fs=require("node:fs");
 const admin=fs.readFileSync(require.resolve("./admin.js"),"utf8");
 const html=fs.readFileSync(require.resolve("../index.html"),"utf8");
 assert.doesNotMatch(admin,/preset\?\.value\|\|"15"/);
 assert.doesNotMatch(admin,/WORLD COLONIES Season|WC-S/);
 assert.match(html,/Seleccioná la duración/);
 assert.doesNotMatch(html,/15 días \(predeterminada\)/);
 assert.doesNotMatch(html,/season(?:Land|Avatar|Shield|AttackBoost)Price[^>]*value=/);
 assert.doesNotMatch(html,/id="seasonToken(?:Name|Symbol)"[^>]*value=/);
 assert.match(html,/seasonPresaleDurationDays/);
 assert.match(admin,/parsePresaleDurationDays/);
 assert.match(admin,/setSeasonLandPresaleDuration/);
 assert.match(admin,/landPresaleDurationConfigured/);
});
test("admin panel checks EOA contract ownership and the Safe separately",()=>{
 const fs=require("node:fs");
 const admin=fs.readFileSync(require.resolve("./admin.js"),"utf8");
 const config=fs.readFileSync(require.resolve("../config.js"),"utf8");
 assert.match(config,/ownerAddress: "0xB893/);
 assert.match(config,/safeAddress: "0x998/);
 assert.match(admin,/expectedOwner=cfg\.admin\?\.ownerAddress/);
 assert.match(admin,/expectedSafe=cfg\.admin\?\.safeAddress/);
 assert.match(admin,/safeOwners.length!==1/);
 assert.doesNotMatch(admin,/owner.toLowerCase()!==cfg.admin.safeAddress/);
});

test("admin parcel-sale action can only resume an already-started paused sale",()=>{
 const fs=require("node:fs");
 const admin=fs.readFileSync(require.resolve("./admin.js"),"utf8");
 const start=admin.indexOf("async function openAdminSale(kind){");
 const end=admin.indexOf("async function toggleAdminEmergencyPause()",start);
 const block=admin.slice(start,end);
 assert.match(block,/if\(!started\)throw Error\("La apertura inicial de parcelas es automática/);
 assert.match(block,/if\(!salePaused&&Number\(moduleState\)!==1\)/);
 assert.doesNotMatch(block,/method:"startSale"/);
 assert.match(block,/method:"resumeSale"/);
 const moduleStart=admin.indexOf("async function setAdminModuleState(id,state){");
 const moduleEnd=admin.indexOf("async function openAdminSale(kind){",moduleStart);
 const moduleBlock=admin.slice(moduleStart,moduleEnd);
 assert.match(moduleBlock,/item\.sale==="land"&&state!==1/);
});

test("consumables health probe does not depend on the external ranking indexer",()=>{
 const fs=require("node:fs");
 const admin=fs.readFileSync(require.resolve("./admin.js"),"utf8");
 assert.match(admin,/if\(key==="consumables"\)return runMerkleHealthProbe\(key,timeout\)/);
 assert.match(admin,/if\(\["ranking","finalization","prizes","rewards"\]\.includes\(key\)\)/);
});

test("ranking health probe uses the external indexer and does not depend on RankingEngine",()=>{
 const fs=require("node:fs");
 const admin=fs.readFileSync(require.resolve("./admin.js"),"utf8");
 assert.match(admin,/fetchExternalRanking\(seasonId\)/);
 assert.match(admin,/snapshot\.entries/);
 assert.doesNotMatch(admin,/ranking\.topEntries\(100\)/);
 assert.doesNotMatch(admin,/rankingEngineOf/);
 assert.doesNotMatch(admin,/isModuleOperational\(seasonId,5\)/);
});

test("overall health cannot be OK until every registered module has been checked",()=>{
 const required=["rpc","wallet","attacks","ranking"];
 assert.equal(health.summarize({rpc:{status:"OK"}},required),health.STATUS.UNCHECKED);
 assert.equal(health.summarize({rpc:{status:"OK"},wallet:{status:"OK"},attacks:{status:"OK"},ranking:{status:"OK"}},required),health.STATUS.OK);
 assert.equal(health.summarize({rpc:{status:"OK"},wallet:{status:"OK"},attacks:{status:"FALLO"},ranking:{status:"OK"}},required),health.STATUS.FAIL);
});

test("combat health probe uses avatar-based capacity and no removed fixed-limit getter",()=>{
 const fs=require("node:fs");
 const admin=fs.readFileSync(require.resolve("./admin.js"),"utf8");
 assert.match(admin,/combat\.ATTACK_WINDOW\(\)/);
 assert.match(admin,/avatarNFT\.totalMinted\(\)/);
 assert.doesNotMatch(admin,/MAX_ATTACKS_PER_WINDOW/);
});


test("production health probe verifies season, token, land and operational module state",()=>{
 const fs=require("node:fs");
 const admin=fs.readFileSync(require.resolve("./admin.js"),"utf8");
 assert.match(admin,/production\.seasonManager\(\)/);
 assert.match(admin,/production\.seasonToken\(\)/);
 assert.match(admin,/production\.landNFT\(\)/);
 assert.match(admin,/managerCheck\.isModuleOperational\(seasonId,2\)/);
 assert.match(admin,/managerCheck\.emergencyPaused\(\)/);
});

test("combat health probe verifies every critical dependency and operational module state",()=>{
 const fs=require("node:fs");
 const admin=fs.readFileSync(require.resolve("./admin.js"),"utf8");
 for(const expression of [/combat\.seasonManager\(\)/,/combat\.seasonId\(\)/,/combat\.productionEngine\(\)/,/combat\.seasonToken\(\)/,/combat\.landNFT\(\)/,/combat\.avatarNFT\(\)/,/combat\.landProgression\(\)/,/managerCheck\.isModuleOperational\(seasonId,3\)/,/managerCheck\.emergencyPaused\(\)/]) assert.match(admin,expression);
});


test("combat health probe degrades when its required production module is not operational",()=>{
 const fs=require("node:fs");
 const admin=fs.readFileSync(require.resolve("./admin.js"),"utf8");
 assert.match(admin,/managerCheck\.isModuleOperational\(seasonId,2\)/);
 assert.match(admin,/managerCheck\.getModuleState\(seasonId,2\)/);
 assert.match(admin,/!productionOperational\|\|Number\(productionState\)!==0/);
 assert.match(admin,/Producción no operativa/);
});


test("ranking health probe reports external snapshot and production finality",()=>{
 const fs=require("node:fs");
 const admin=fs.readFileSync(require.resolve("./admin.js"),"utf8");
 assert.match(admin,/fetchExternalRanking\(seasonId\)/);
 assert.match(admin,/tokenRead\.productionFinalized\(\)/);
 assert.doesNotMatch(admin,/RankingEngine no está configurado/);
 assert.doesNotMatch(admin,/isModuleOperational\(seasonId,5\)/);
});
test("prize finalization health checks production, prize-processing and emergency dependencies without RankingEngine",()=>{
 const fs=require("node:fs");
 const admin=fs.readFileSync(require.resolve("./admin.js"),"utf8");
 assert.match(admin,/managerCheck\.isModuleOperational\(seasonId,6\)/);
 assert.match(admin,/tokenRead\.productionFinalized\(\)/);
 assert.match(admin,/emergencyPaused/);
 assert.match(admin,/!auditChecks\.every\(Boolean\)/);
 assert.doesNotMatch(admin,/isModuleOperational\(seasonId,5\)/);
});
test("reward claim health checks claims module and global pause without legacy allocation state",()=>{
 const fs=require("node:fs");
 const admin=fs.readFileSync(require.resolve("./admin.js"),"utf8");
 assert.match(admin,/managerCheck\.isModuleOperational\(seasonId,7\)/);
 assert.match(admin,/!claimsOperational\|\|Number\(claimsState\)!==0\|\|emergencyPaused/);
 assert.doesNotMatch(admin,/allocationProgress/);
});
test("player rules display persistent ranking points and the 100-position prize schedule",()=>{
 const fs=require("node:fs");
 const root=require("node:path").resolve(__dirname,"../..");
 const mainHtml=fs.readFileSync(require("node:path").join(root,"web","index.html"),"utf8");
 const parcels=fs.readFileSync(require("node:path").join(__dirname,"parcels.js"),"utf8");
 assert.match(mainHtml,/Puntuación de ranking/);
 assert.match(mainHtml,/hasta 100 ganadores/);
 assert.match(mainHtml,/pesos de las posiciones ocupadas se normalizan/);
 assert.doesNotMatch(mainHtml,/conservar el saldo elegible completo|primeros 100:/i);
 assert.match(parcels,/rankingScoreOf\(requestedWallet\)/);
 assert.doesNotMatch(parcels,/eligibleBalanceOf\(requestedWallet\)/);
});
