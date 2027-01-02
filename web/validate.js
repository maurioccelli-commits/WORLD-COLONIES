const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const htmlPath = path.join(__dirname, "index.html");
const html = fs.readFileSync(htmlPath, "utf8");
const scriptSources = [...html.matchAll(/<script\s+src=["']([^"']+)["']/gi)].map(match => match[1]);
const localScripts = scriptSources.filter(source => source.startsWith("./")).map(source => path.resolve(__dirname, source));
const expectedOrder = [
  "config.js",
  "modules/world-app.js",
  "modules/world-transactions.js",
  "modules/land-purchase-journal.js",
  "modules/refresh-coordinator.js",
  "modules/core.js",
  "modules/seasons.js",
  "modules/phase-hud.js",
  "modules/tokens.js",
  "modules/wallet.js",
  "modules/parcels.js",
  "modules/production.js",
  "modules/avatars.js",
  "modules/combat.js",
  "modules/ranking.js",
  "modules/rewards.js",
  "modules/live-data.js",
  "modules/globe.js",
  "modules/admin-health.js",
  "modules/season-creator.js",
  "modules/admin.js",
  "modules/rules.js"
];
const actualOrder = localScripts.map(file => path.relative(__dirname, file).replace(/\\/g, "/"));

if (html.match(/<script>([\s\S]*?)<\/script>/i)) {
  throw new Error("Application code must stay in external modules, not return to one large inline script.");
}
if (!html.includes('id="rulesIndex"') || !html.includes('data-rule-open="season"') || !html.includes('data-rule-open="levels"') || !html.includes('data-rule-open="combat"') || !html.includes('data-rule-open="items"') || !html.includes('data-rule-open="prizes"') || !html.includes('id="rulesBack"') || !html.includes('class="rulesCards"')) {
  throw new Error("The approved Rules category cards and detail navigation are missing.");
}
if (JSON.stringify(actualOrder) !== JSON.stringify(expectedOrder)) {
  throw new Error("Frontend modules are missing or loaded in the wrong order: " + actualOrder.join(", "));
}

const worldAppAdapterPath = path.join(__dirname, "modules", "world-app.js");
const worldAppAdapter = fs.readFileSync(worldAppAdapterPath, "utf8");
const walletSource = fs.readFileSync(path.join(__dirname, "modules", "wallet.js"), "utf8");
const worldTransactionsSource = fs.readFileSync(path.join(__dirname, "modules", "world-transactions.js"), "utf8");
const purchaseJournalSource = fs.readFileSync(path.join(__dirname, "modules", "land-purchase-journal.js"), "utf8");
const parcelSource = fs.readFileSync(path.join(__dirname, "modules", "parcels.js"), "utf8");
const coreSource = fs.readFileSync(path.join(__dirname, "modules", "core.js"), "utf8");
const globeSource = fs.readFileSync(path.join(__dirname, "modules", "globe.js"), "utf8");
const rankingSource = fs.readFileSync(path.join(__dirname, "modules", "ranking.js"), "utf8");
const avatarSource = fs.readFileSync(path.join(__dirname, "modules", "avatars.js"), "utf8");
const adminSource = fs.readFileSync(path.join(__dirname, "modules", "admin.js"), "utf8");
const rewardsSource = fs.readFileSync(path.join(__dirname, "modules", "rewards.js"), "utf8");
const seasonsSource = fs.readFileSync(path.join(__dirname, "modules", "seasons.js"), "utf8");
const phaseHudSource = fs.readFileSync(path.join(__dirname, "modules", "phase-hud.js"), "utf8");
const tokensSource = fs.readFileSync(path.join(__dirname, "modules", "tokens.js"), "utf8");
const productionSource = fs.readFileSync(path.join(__dirname, "modules", "production.js"), "utf8");
const combatSource = fs.readFileSync(path.join(__dirname, "modules", "combat.js"), "utf8");
const configSource = fs.readFileSync(path.join(__dirname, "config.js"), "utf8");
if (!globeSource.includes('getContext("webgl2"') || !globeSource.includes("drawGlobeWebGL") || !globeSource.includes("drawArraysInstanced") || !globeSource.includes("previewBuildMarker") || !globeSource.includes('$("targetPanel").classList.remove("hidden")') || !globeSource.includes("Parcela disponible. La compra se realiza desde Mis parcelas.") || !html.includes('id="targetPanel" class="panel targetPanel hidden"') || !html.includes('id="closeTargetPanel"') || !html.includes(".worldExit{max-width:45vw") || !html.includes(".globeWallet{max-width:43vw}") || !rankingSource.includes('<table class="table">') || !html.includes('<table class="table">')) {
  throw new Error("The preview must retain WebGL2, the visible renderer marker, the selected parcel details, compact world navigation, and the rules/ranking tables.");
}
if (!coreSource.includes("function nextUpgradeAt(uint256) view returns(uint256)") ||
    !coreSource.includes("function lastUpgradeAt(uint256) view returns(uint64)") ||
    !globeSource.includes("progression.nextUpgradeAt(id)") ||
    !globeSource.includes("cooldownRemaining===null") ||
    !parcelSource.includes("currentProgression.nextUpgradeAt(id)") ||
    !parcelSource.includes("La mejora se habilitará al terminar las seis horas")) {
  throw new Error("Parcel upgrades must expose, display, and enforce the independent on-chain six-hour cooldown.");
}
if (!worldAppAdapter.includes("@worldcoin/minikit-js@2.0.3/+esm") ||
    !worldAppAdapter.includes("MiniKit.isInWorldApp()") ||
    !worldAppAdapter.includes("getWorldAppProvider()")) {
  throw new Error("The World App-only MiniKit bootstrap or pinned SDK import is missing.");
}
const playerWalletFlow = walletSource.slice(
  walletSource.indexOf("async function connectWallet(){"),
  walletSource.indexOf("function reconnectAfterWalletEvent")
);
if (playerWalletFlow.includes("window.ethereum") ||
    playerWalletFlow.includes("wallet_switchEthereumChain") ||
    playerWalletFlow.includes("wallet_addEthereumChain")) {
  throw new Error("The World App player wallet flow must not use injected wallets or external network switching.");
}
if (!walletSource.includes("async function connectAdminWallet()") ||
    !walletSource.includes("new ethers.BrowserProvider(window.ethereum") ||
    !walletSource.includes("Number(network.chainId)!==480") ||
    !adminSource.includes("owners.length===1") ||
    !adminSource.includes("BigInt(threshold)===1n") ||
    !adminSource.includes("cfg.admin?.safeAddress")) {
  throw new Error("The separate MetaMask administration flow must validate the configured 1-of-1 Safe on World Chain Mainnet.");
}
if (/new ethers\.Contract\([^\n]*,\s*signer\)/.test(walletSource) ||
    !walletSource.includes('new ethers.Contract(addr("seasonManager"),MANAGER_ABI,provider)') ||
    !walletSource.includes('new ethers.Contract(addr("landSale"),SALE_ABI,provider)')) {
  throw new Error("Legacy contract instances must remain read-only; wallet writes must be migrated to the MiniKit transaction adapter first.");
}

const allWalletContractSources = [walletSource, parcelSource, avatarSource, adminSource, rewardsSource, seasonsSource, tokensSource, productionSource, combatSource];
if (allWalletContractSources.some(source => /new ethers\.Contract\([^\n]*,\s*signer\)/.test(source))) {
  throw new Error("No contract instance may be connected to an ethers signer; contract reads must be provider-only.");
}
const directWritePattern = /\.(?:register|approve|upgradeLand|finalizeSeason|claimPrize|claimPrizeFor|grantLand|grantAvatars|processSeasonFinalization|setSeasonProgression|setModuleState|setEmergencyPause|startSale|resumeSale|openLandSales|openAvatarSales)\s*\(/;
if ([walletSource, parcelSource, avatarSource, adminSource, rewardsSource].some(source => directWritePattern.test(source))) {
  throw new Error("A legacy direct contract write remains; all player/admin writes must use the MiniKit adapter.");
}
for (const source of [walletSource, parcelSource, avatarSource, adminSource, rewardsSource, productionSource, combatSource]) {
  if (/WC_WORLD_TRANSACTIONS\.submit(?:ContractCall|AtomicBatch)/.test(source) === false && source !== adminSource) {
    throw new Error("A contract-writing module is missing the MiniKit transaction adapter.");
  }
}
if (!adminSource.includes("submitAtomicBatch(transactions,{provider,expectedSender:wallet})") ||
    !adminSource.includes("createAdminSafeBatch") ||
    !rewardsSource.includes('submitContractCall(vault,signature,args,provider)') ||
    !rewardsSource.includes('claimPrize(uint256,uint256,uint256,uint256,bytes32[])') ||
    !walletSource.includes('submitContractCall(playerRegistry,"register"') ||
    !parcelSource.includes('submitContractCall(currentProgression,"upgradeLand"') ||
    !avatarSource.includes('submitContractCall(currentWld,"approve"')) {
  throw new Error("Player registration, rewards, upgrades, approvals, and administrative operations must be routed through MiniKit (or Safe export).");
}
if (!coreSource.includes('"function lastClaimAt(uint256) view returns(uint64)"') ||
    !coreSource.includes('"function claimBatch(uint256[])"') ||
    coreSource.includes("lastGlobalClaimAt")) {
  throw new Error("The frontend ProductionEngine ABI must match the independent per-parcel cooldown and bounded batch claim contract.");
}
if (!parcelSource.includes("buyAvailableLands.estimateGas") ||
    !parcelSource.includes("const requested=Number(input?.value||0)") ||
    !parcelSource.includes("requested>LAND_BATCH_MAX_PER_OPERATION") ||
    !parcelSource.includes("prepared.push(requested)") ||
    parcelSource.includes("await execute(half);await execute(quantity-half)") ||
    !purchaseJournalSource.includes("quantity>100") ||
    !html.includes('max="100"')) {
  throw new Error("Grouped parcel purchases must accept 1–100 plots and submit the complete chosen quantity in one atomic transaction without partial splitting.");
}
if (!productionSource.includes("claimBatch.estimateGas") ||
    !productionSource.includes("planSafeClaimBatches") ||
    !productionSource.includes("gasBudget") ||
    !productionSource.includes("estimated*125n/100n") ||
    !productionSource.includes("productionClaimAvailability(signal,false)") ||
    !productionSource.includes("TRANSACTION_REVERTED") ||
    !productionSource.includes("USER_OP_FAILED") ||
    !productionSource.includes("await executeClaimBatch(batch.slice(0,middle))")) {
  throw new Error("Production claims must adaptively split batches using an estimated gas budget and keep refresh checks lightweight.");
}
if (!productionSource.includes('submitContractCall(currentProduction,"claimBatch"') ||
     !productionSource.includes('currentProduction.lastClaimAt(id)') ||
     !productionSource.includes('currentLand.mintedAt(id)') ||
     productionSource.includes('lastGlobalClaimAt') ||
    !combatSource.includes('const method=useBoost?"attackWithBoost":"attack"') ||
    !combatSource.includes('submitContractCall(currentCombat,method,[id],provider)') ||
    !combatSource.includes('submitContractCall(combatConsumables,"activateShield"') ||
    !combatSource.includes('submitAtomicBatch([') ||
    !adminSource.includes('method:"finalizeSeason"') ||
    rewardsSource.includes('submitContractCall(vault,"finalizeSeason"') ||
    rewardsSource.includes("ROOT_REVIEW_PERIOD") ||
    rankingSource.includes("ROOT_REVIEW_PERIOD")) {
  throw new Error("Production claims must use per-parcel cooldowns and bounded claimBatch writes; combat and consumables must use the confirmed MiniKit adapter, while claim activation stays owner-only in the admin audit panel without a review timer.");
}
if (/new ethers[.]Contract[(][^\n]*,[ ]*signer[)]/.test(seasonsSource) ||
    /new ethers[.]Contract[(][^\n]*,[ ]*signer[)]/.test(tokensSource)) {
  throw new Error("Season and token contract instances must remain read-only.");
}
if (!walletSource.includes("window.WC_WORLD_PROVIDER") ||
    !walletSource.includes("const target=480;") ||
    !configSource.includes("chainId: 480")) {
  throw new Error("The wallet flow must use the World App provider on World Chain Mainnet (480).");
}
const connectWalletStart = walletSource.indexOf("async function connectWallet(){");
const providerBinding = walletSource.indexOf("bindWorldAppProviderEvents(window.WC_WORLD_PROVIDER)", connectWalletStart);
const worldAppReadyAwait = walletSource.indexOf("await window.WCWorldAppReady", connectWalletStart);
if (connectWalletStart < 0 || worldAppReadyAwait < 0 || providerBinding < worldAppReadyAwait ||
    !walletSource.includes('worldProvider.on("accountsChanged"') ||
    !walletSource.includes('worldProvider.on("chainChanged"') ||
    walletSource.includes('if(window.WC_WORLD_PROVIDER&&typeof window.WC_WORLD_PROVIDER.on')) {
  throw new Error("World App account/network listeners must bind after the asynchronous MiniKit provider is ready.");
}
const preflight = walletSource.indexOf('connectStage="network_preflight";', connectWalletStart);
const authRequest = walletSource.indexOf('provider.send("eth_requestAccounts",[])', connectWalletStart);
const postAuthNetworkCheck = walletSource.indexOf('connectStage="network_verification";', connectWalletStart);
if (preflight < 0 || authRequest < 0 || postAuthNetworkCheck < 0 ||
    !(providerBinding < preflight && preflight < authRequest && authRequest < postAuthNetworkCheck)) {
  throw new Error("World Chain 480 must be checked before requesting wallet access and checked again after authorization.");
}
if (!worldTransactionsSource.includes("transactions:normalized") ||
    !worldTransactionsSource.includes("options.onSubmitted") ||
    !purchaseJournalSource.includes("wc.land-purchase-journal.v1") ||
    !worldTransactionsSource.includes("chainId:480") ||
    !worldTransactionsSource.includes("/api/v2/minikit/userop/") ||
    !worldTransactionsSource.includes("USER_OP_PENDING") ||
    !worldTransactionsSource.includes("waitForTransactionReceipt") ||
    !worldTransactionsSource.includes("provider.waitForTransaction")) {
  throw new Error("The World App adapter must submit the pinned v2 atomic payload and verify a successful on-chain receipt.");
}
if (!parcelSource.includes("submitAtomicBatch") ||
    !parcelSource.includes("encodeFunctionData(\"buyLand\"") ||
    !parcelSource.includes("encodeFunctionData(\"buyAvailableLands\"") ||
    !parcelSource.includes("LandPurchased") ||
    !parcelSource.includes("LandsPurchased") ||
    !parcelSource.includes("WC_LAND_PURCHASE_JOURNAL") ||
    !avatarSource.includes("submitAtomicBatch") ||
    !avatarSource.includes("encodeFunctionData(\"buyAvatars\"") ||
    !avatarSource.includes("AvatarsPurchased")) {
  throw new Error("Parcel purchases must support unitary map buys and automatic contract-assigned batches with safe journal recovery; avatar purchases must remain atomic.");
}
if (!worldAppAdapter.includes("window.WC_WORLD_APP_BATCH_READY=false") ||
    !parcelSource.includes("window.WC_WORLD_APP_BATCH_READY!==true") ||
    !avatarSource.includes("window.WC_WORLD_APP_BATCH_READY!==true")) {
  throw new Error("Parcel and avatar purchases must remain disabled until real World App validation is complete.");
}

const sources = [];
for (const scriptPath of localScripts) {
  if (!fs.existsSync(scriptPath)) {
    throw new Error("Missing local application script: " + path.relative(__dirname, scriptPath));
  }
  const source = fs.readFileSync(scriptPath, "utf8");
  new vm.Script(source, { filename: path.relative(process.cwd(), scriptPath) });
  sources.push(source);
}

// Parse the scripts together as well: this catches duplicate top-level const/let declarations
// that would fail when classic browser scripts share the page's global lexical scope.
new vm.Script(sources.join("\n;\n"), { filename: "web:combined-classic-scripts" });

const declaredFunctions = new Set([...sources.join("\n").matchAll(/^(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/gm)].map(match => match[1]));
const inlineHandlers = [...html.matchAll(/\bon(?:click|change|input|keyup|keydown|submit)\s*=\s*["']\s*([A-Za-z_$][\w$]*)\s*\(/gi)].map(match => match[1]);
const missingHandlers = [...new Set(inlineHandlers)].filter(name => !declaredFunctions.has(name));
if (missingHandlers.length) {
  throw new Error("Visible controls reference missing functions: " + missingHandlers.join(", "));
}
const elementIds = [...html.matchAll(/\bid=["']([^"']+)["']/g)].map(match => match[1]);
const duplicateIds = elementIds.filter((id, index) => elementIds.indexOf(id) !== index);
if (duplicateIds.length) throw new Error("Duplicate HTML element IDs: " + [...new Set(duplicateIds)].join(", "));
if (!elementIds.includes("refreshStatus")) throw new Error("The independent refresh status indicator is missing.");
const hudMarkup = html.match(/<nav class="hud"[\s\S]*?<\/nav>/)?.[0] || "";
const expectedHudTabs = ["colony", "lands", "combat", "avatars", "market", "ranking", "rules"];
const actualHudTabs = [...hudMarkup.matchAll(/data-tab="([^"]+)"/g)].map(match => match[1]).filter(tab => tab !== "admin");
if (JSON.stringify(actualHudTabs) !== JSON.stringify(expectedHudTabs)) {
  throw new Error("Bottom HUD navigation is incorrect: " + actualHudTabs.join(", "));
}
if (/data-tab="reserves"|Ataque y defensa/.test(hudMarkup) ||
    html.includes('id="page-reserves"') || html.includes("Gestión de fuerzas") ||
    !elementIds.includes("combatToolsPanel") || !elementIds.includes("buyShieldsBtn") || !elementIds.includes("buyBoostsBtn")) {
  throw new Error("Combat resources must live inside Mis parcelas, not in a separate reserves/attack-defense page.");
}
const landsStart=html.indexOf('<section id="page-lands"');
const avatarsStart=html.indexOf('<section id="page-avatars"',landsStart);
const combatStart=html.indexOf('<section id="page-combat"',avatarsStart);
const rankingStart=html.indexOf('<section id="page-ranking"',combatStart);
const landsMarkup=html.slice(landsStart,avatarsStart);
const combatMarkup=html.slice(combatStart,rankingStart);
if(!landsMarkup.includes('id="buyParcelBatchBtn"') || !landsMarkup.includes('id="parcelBatchQuantity"') ||
   combatMarkup.includes('buyParcelBatchBtn') || combatMarkup.includes('parcelBatchQuantity')) {
  throw new Error("Grouped parcel quantity must be entered only in Mis parcelas; map selection remains individual.");
}
if (!html.includes('id="page-market" class="page"') || !elementIds.includes("buySeasonTokenBtn") || !elementIds.includes("sellSeasonTokenBtn")) {
  throw new Error("The season-token market must have its own HUD page and buy/sell actions.");
}
if (!elementIds.includes("section-parcels") || !elementIds.includes("section-avatars")) {
  throw new Error("The Mis parcelas and Mis avatares HUD destinations need real section anchors.");
}
for (const pageId of ["page-lands", "page-avatars"]) {
  if (!html.includes(`id="${pageId}" class="page"`)) {
    throw new Error("The Mis parcelas and Mis avatares destinations must be independent pages.");
  }
}
for (const sectionId of ["section-parcels", "section-avatars"]) {
  const sectionPattern = new RegExp("<section\\b[^>]*\\bid=[\"']" + sectionId + "[\"']");
  if (!sectionPattern.test(html)) {
    throw new Error("The independent parcel and avatar pages must preserve their original content sections.");
  }
}
if (!sources.some(source => source.includes(" const page=tab;"))) {
  throw new Error("HUD destinations must route directly to their independent pages.");
}

if (!html.includes('id="phaseHud"') ||
    !html.includes('id="phaseAllowed"') ||
    !html.includes('id="phaseBlocked"') ||
    !html.includes('id="phaseNextCountdown"') ||
    !html.includes('id="phaseEndCountdown"') ||
    !phaseHudSource.includes("function phasePermissionsFor") ||
    !phaseHudSource.includes('label:"Cobro de producción",allowed:false') ||
    !phaseHudSource.includes("isLandSalesWindowOpen")) {
  throw new Error("The persistent phase HUD must show the approved action matrix and live countdowns.");
}
if (!html.includes("WORLD COLONIES no añade una comisión propia")) {
  throw new Error("The market page must state that the game adds no direct swap fee.");
}


require(path.join(__dirname, "modules", "world-transactions.test.js"));
require(path.join(__dirname, "modules", "refresh-coordinator.test.js"));
require(path.join(__dirname, "modules", "combat.test.js"));
require(path.join(__dirname, "modules", "parcels.test.js"));
require(path.join(__dirname, "modules", "core.test.js"));
require(path.join(__dirname, "modules", "phase-hud.test.js"));
require(path.join(__dirname, "modules", "land-purchase-journal.test.js"));
require(path.join(__dirname, "modules", "admin-health.test.js"));
require(path.join(__dirname, "modules", "season-creator.test.js"));
console.log("Validated " + localScripts.length + " ordered frontend scripts and their shared global scope.");
