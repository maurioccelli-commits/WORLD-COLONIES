const cfg=window.WORLD_COLONIES_CONFIG||{};
const refreshCoordinator=window.WCRefreshCoordinator.create({timeoutMs:15000,retries:1,retryDelayMs:350});
const zero="0x0000000000000000000000000000000000000000";
const $=id=>document.getElementById(id);
const MANAGER_ABI=["function seasonCount() view returns(uint256)","function seasons(uint256) view returns(address token,uint64 startTime,uint64 endTime)","function seasonState(uint256) view returns(uint8)","function currentSeasonPhase(uint256) view returns(uint8)","function nextSeasonForSale() view returns(uint256)"];
const LAND_ABI=["function MAX_LANDS() view returns(uint256)","function totalMinted() view returns(uint256)","function ownerOf(uint256) view returns(address)","function mintedAt(uint256) view returns(uint64)","function landCountOf(address) view returns(uint256)","event LandMinted(uint256 indexed landId,address indexed owner,uint64 mintedTimestamp)"];
const SALE_ABI=["function wld() view returns(address)","function landPrice() view returns(uint256)","function saleStarted() view returns(bool)","function paused() view returns(bool)","function buyLand(uint256 landId) returns(uint256)"];
const AVATAR_SALE_ABI=["function wld() view returns(address)","function avatarNFT() view returns(address)","function AVATAR_PRICE() view returns(uint256)","function saleStarted() view returns(bool)","function paused() view returns(bool)","function buyAvatars(uint256 quantity) returns(uint256 firstTokenId)","event AvatarsPurchased(address indexed buyer,uint256 indexed prizeSeasonId,uint256 quantity,uint256 totalPaid,uint256 prizeAmount,uint256 developmentAmount,uint256 creatorAmount,uint256 firstTokenId)"];
const AVATAR_NFT_ABI=["function avatarCountOf(address) view returns(uint256)","function totalMinted() view returns(uint256)"];
const PLAYER_REGISTRY_ABI=["function isRegistered(address) view returns(bool)","function registeredAt(address) view returns(uint64)","function totalRegistered() view returns(uint256)","function register()"];
const ADMIN_ASSET_CONTROLLER_ABI=["function owner() view returns(address)","function registry() view returns(address)","function landNFT() view returns(address)","function avatarNFT() view returns(address)","function seasonManager() view returns(address)","function progressionForSeason(uint256) view returns(address)","function setSeasonProgression(uint256,address)","function grantLand(uint256,address,uint256,uint8,uint8)","function grantAvatars(uint256,address,uint256) returns(uint256)"];
const TOKEN_ABI=["function balanceOf(address) view returns(uint256)","function eligibleBalanceOf(address) view returns(uint256)","function freeBalanceOf(address) view returns(uint256)","function activeAttackReserveOf(address) view returns(uint256)","function attackReserveOf(address) view returns(uint256)","function attackReserveUntil(address) view returns(uint64)","function defenseReserveOf(address) view returns(uint256)","function activeDefenseReserveOf(address) view returns(uint256)","function decimals() view returns(uint8)","function symbol() view returns(string)"];
const PRODUCTION_ABI=["function seasonId() view returns(uint256)","function tokensPerLandPerHour() view returns(uint256)","function pendingProduction(uint256) view returns(uint256 completeHours,uint256 amount)","function claimProduction(uint256[])"];
const LAND_PROGRESSION_ABI=["function owner() view returns(address)","function adminController() view returns(address)","function seasonId() view returns(uint256)","function seasonManager() view returns(address)","function levelOf(uint256) view returns(uint8)","function specializationOf(uint256) view returns(uint8)","function defenseCapOf(uint256) view returns(uint256)","function defenseTokensForFullProtectionOf(uint256) view returns(uint256)","function upgradeLand(uint256,uint8)"];
const COMBAT_ABI=["function ATTACK_WINDOW() view returns(uint256)","function nextAttackId() view returns(uint256)","function attack(uint256) returns(uint256)","function assignAttack(uint256)","function setDefenseReserve(uint256)","function combatReservesOf(address) view returns(uint256 activeAttack,uint256 defense,uint64 attackExpiresAt,uint256 freeBalance)","function attacksUsedInWindow(address) view returns(uint256)","function currentAttackWindow(address) view returns(uint256)","event AttackResolved(uint256 indexed attackId,address indexed attacker,address indexed defender,uint256 landId,uint256 productionAvailable,uint256 attackForce,uint256 defenseForce,uint256 stolenAmount)"];
const RANK_ABI=["function scores(address) view returns(uint256)","function finalized() view returns(bool)","function finalizationStarted() view returns(bool)","function winnerCount() view returns(uint256)","function winnerAt(uint256) view returns(address account,uint256 score)","function topEntries(uint256) view returns(address[] accounts,uint256[] entryScores)"];
const VAULT_ABI=["function prizePool(uint256) view returns(uint256)","function seasonFinalized(uint256) view returns(bool)","function prizeAmount(uint256,address) view returns(uint256)","function prizeClaimed(uint256,address) view returns(bool)","function claimPrize(uint256)","function claimPrizeFor(uint256,address)","function prizeScheduleLength(uint256) view returns(uint256)","function prizeShareBps(uint256,uint256) view returns(uint16)","function rankingEngineOf(uint256) view returns(address)","function allocationProgress(uint256) view returns(uint256 nextGroupStart,uint256 scanCursor,uint256 payoutCursor,bool groupReady,bool complete)","function processSeasonFinalization(uint256,uint256)","function MAX_PROCESS_BATCH() view returns(uint256)"];
const ERC20_ABI=["function balanceOf(address) view returns(uint256)","function allowance(address,address) view returns(uint256)","function approve(address,uint256)"];
let provider,signer,wallet,manager,land,sale,avatarNFT,avatarSale,playerRegistry,adminAssetController,token,production,progression,combat,ranking,vault,wld,season,ownedIds=[],globeOccupiedIds=new Set(),landEventOwners=new Map(),landEventIndexBlock=0,landEventIndexDeploymentBlock=0,refreshAllInFlight=false,refreshAllPromise=null,refreshAllPending=false,walletConnectionInProgress=false,walletReconnectTimer=null,walletSessionEpoch=0,seasonId=Number(cfg.seasonId??0),tokenDecimals=18,tokenSymbol="CLY",refreshTimer,liveRefreshTimer,saleAvailable=false,lastAttackBlock=0,attackFeedItems=[],readProvider,liveCombat,liveRanking,liveToken,liveSeasonId=0,liveTokenDecimals=18,liveTokenSymbol="CLY";

function configured(name){const value=cfg.contracts?.[name];return value&&ethers.isAddress(value)&&value.toLowerCase()!==zero.toLowerCase()}
function seasonAddress(name){const value=cfg.seasonContracts?.[String(seasonId)]?.[name];return value&&ethers.isAddress(value)&&value.toLowerCase()!==zero.toLowerCase()?value:zero}
function fmt(value,decimals=18,max=2){return Number(ethers.formatUnits(value,decimals)).toLocaleString("es-AR",{maximumFractionDigits:max})}
function fmtExact(value,decimals=18){let exact=ethers.formatUnits(value,decimals);if(exact.includes("."))exact=exact.replace(/0+$/,"").replace(/\.$/,"");return exact}
function log(message){const el=$("activity");el.textContent=new Date().toLocaleTimeString("es-AR")+" · "+message+"\n"+el.textContent}
function setText(id,value){const el=$(id);if(el)el.textContent=value}
function setDisabled(id,value){const el=$(id);if(el)el.disabled=!!value}
function short(addr){return addr?addr.slice(0,6)+"…"+addr.slice(-4):"—"}
function timeString(seconds){if(seconds<=0)return "00:00:00";const d=Math.floor(seconds/86400),h=Math.floor(seconds%86400/3600),m=Math.floor(seconds%3600/60),s=seconds%60;return d?d+"d "+h+"h "+m+"m":String(h).padStart(2,"0")+":"+String(m).padStart(2,"0")+":"+String(s).padStart(2,"0")}
function notice(id,msg,kind="warn"){const el=$(id);el.textContent=msg;el.className="notice "+kind}
function addr(name){return cfg.contracts?.[name]||zero}
function switchTab(tab){
 const page=tab==="lands"||tab==="avatars"?"colony":tab;
 document.body.classList.toggle("world-view",page==="combat");
 document.querySelectorAll(".tab").forEach(b=>b.classList.toggle("active",b.dataset.tab===tab));
 document.querySelectorAll(".page").forEach(p=>p.classList.toggle("active",p.id==="page-"+page));
 if(page==="combat")requestAnimationFrame(()=>{resizeGlobe();drawGlobe()});
 if(tab==="lands"||tab==="avatars"){
  const section=$(tab==="lands"?"section-parcels":"section-avatars");
  requestAnimationFrame(()=>section?.scrollIntoView({behavior:"smooth",block:"start"}));
 }else if(page==="colony")window.scrollTo({top:0,behavior:"smooth"});
}
document.querySelectorAll(".tab").forEach(b=>b.addEventListener("click",()=>switchTab(b.dataset.tab)));

