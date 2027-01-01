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
 assert.match(admin,/expectedOwner=cfg\\.admin\\?\\.ownerAddress/);
 assert.match(admin,/expectedSafe=cfg\\.admin\\?\\.safeAddress/);
 assert.match(admin,/safeOwners.length!==1/);
 assert.doesNotMatch(admin,/owner.toLowerCase()!==cfg.admin.safeAddress/);
});

test("ranking health probe compares the heap with persistent historical ranking scores, not transferable provenance",()=>{
 const fs=require("node:fs");
 const admin=fs.readFileSync(require.resolve("./admin.js"),"utf8");
 assert.match(admin,/ranking\.topEntries\(100\)/);
 assert.match(admin,/rankingScoreOf\(account\)/);
 assert.doesNotMatch(admin,/tokenRead\.eligibleBalanceOf\(account\)/);
 assert.match(admin,/ranking\.seasonToken\(\)/);
 assert.match(admin,/snapshot\.entries\.slice\(0,100\)/);
 assert.match(admin,/Puntuación \"\+tokenSymbol/);
 assert.match(admin,/managerCheck\.isModuleOperational\(seasonId,5\)/);
 assert.match(admin,/managerCheck\.emergencyPaused\(\)/);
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


test("ranking health probe reports production and ranking dependencies instead of a false healthy state",()=>{
 const fs=require("node:fs");
 const admin=fs.readFileSync(require.resolve("./admin.js"),"utf8");
 assert.match(admin,/tokenRead\.productionFinalized\(\)/);
 assert.match(admin,/managerCheck\.isModuleOperational\(seasonId,2\)/);
 assert.match(admin,/managerCheck\.isModuleOperational\(seasonId,5\)/);
 assert.match(admin,/productionBlocked/);
});
test("prize finalization health checks production, ranking, prize-processing and emergency dependencies",()=>{
 const fs=require("node:fs");
 const admin=fs.readFileSync(require.resolve("./admin.js"),"utf8");
 assert.match(admin,/managerCheck\.isModuleOperational\(seasonId,5\)/);
 assert.match(admin,/managerCheck\.isModuleOperational\(seasonId,6\)/);
 assert.match(admin,/tokenRead\.productionFinalized\(\)/);
 assert.match(admin,/emergencyPaused/);
});
test("reward claim health degrades when the claims module or global state blocks claims",()=>{
 const fs=require("node:fs");
 const admin=fs.readFileSync(require.resolve("./admin.js"),"utf8");
 assert.match(admin,/managerCheck\.isModuleOperational\(seasonId,7\)/);
 assert.match(admin,/claimsBlocked/);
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
