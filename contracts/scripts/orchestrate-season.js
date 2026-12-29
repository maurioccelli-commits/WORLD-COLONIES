"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { ethers } = require("hardhat");

const CONTRACTS_DIR = path.resolve(__dirname, "..");
const STATE_DIR = path.join(CONTRACTS_DIR, "season-orchestration-state");
const REQUIRED = [
  "SEASON_MANAGER_ADDRESS", "PRIZE_VAULT_ADDRESS", "PLAYER_REGISTRY_ADDRESS",
  "WLD_TOKEN_ADDRESS", "DEVELOPMENT_TREASURY_ADDRESS", "CREATOR_TREASURY_ADDRESS",
  "LAND_PRICE_WLD", "COMBAT_AVATAR_PRICE_WLD", "SHIELD_PRICE_WLD",
  "ATTACK_BOOST_PRICE_WLD", "SEASON_DURATION_DAYS", "PRESALE_DURATION_DAYS"
];
const MANAGER_ABI = [
  "function owner() view returns(address)",
  "function seasonCount() view returns(uint256)",
  "function seasons(uint256) view returns(address token,uint64 startTime,uint64 endTime)",
  "function productionEngineForSeason(uint256) view returns(address)",
  "function prizeVaultForSeason(uint256) view returns(address)",
  "function landPriceOf(uint256) view returns(uint256)",
  "function avatarPriceOf(uint256) view returns(uint256)",
  "function shieldPriceOf(uint256) view returns(uint256)",
  "function attackBoostPriceOf(uint256) view returns(uint256)"
];

function loadAdministratorConfig(env) {
  if (!env.SEASON_CONFIG_PATH) return;
  const configPath = path.resolve(env.SEASON_CONFIG_PATH);
  const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
  if (!config || config.approval?.administratorApproved !== true || config.approval?.openSalesApproved !== false) {
    throw new Error("La configuración debe estar aprobada por administración y mantener las ventas cerradas.");
  }
  const season = config.season || {};
  env.SEASON_DURATION_DAYS = String(season.durationDays ?? "");
  env.PRESALE_DURATION_DAYS = String(season.presaleDays ?? "");
  env.LAND_PRICE_WLD = String(season.landPriceWld ?? "");
  env.COMBAT_AVATAR_PRICE_WLD = String(season.avatarPriceWld ?? "");
  env.SHIELD_PRICE_WLD = String(season.consumables?.shieldPriceWld ?? "");
  env.ATTACK_BOOST_PRICE_WLD = String(season.consumables?.attackBoostPriceWld ?? "");
}

function requireConfiguration(env) {
  const missing = REQUIRED.filter(key => !String(env[key] || "").trim());
  if (missing.length) throw new Error("Faltan decisiones o direcciones obligatorias: " + missing.join(", "));
  for (const key of ["LAND_PRICE_WLD", "COMBAT_AVATAR_PRICE_WLD", "SHIELD_PRICE_WLD", "ATTACK_BOOST_PRICE_WLD"]) {
    let parsed;
    try { parsed = ethers.parseUnits(env[key], 18); } catch { throw new Error(key + " no es un importe WLD válido."); }
    if (parsed <= 0n) throw new Error(key + " debe ser mayor que cero.");
  }
  if (!/^\d+$/.test(env.SEASON_DURATION_DAYS) || Number(env.SEASON_DURATION_DAYS) < 1 || Number(env.SEASON_DURATION_DAYS) > 365) {
    throw new Error("SEASON_DURATION_DAYS debe ser un entero entre 1 y 365.");
  }
  if (!/^\d+$/.test(env.PRESALE_DURATION_DAYS) || Number(env.PRESALE_DURATION_DAYS) < 0 || Number(env.PRESALE_DURATION_DAYS) > 30) {
    throw new Error("PRESALE_DURATION_DAYS debe ser un entero entre 0 y 30.");
  }
  const split = ["CONSUMABLE_PRIZE_BPS", "CONSUMABLE_DEVELOPMENT_BPS", "CONSUMABLE_CREATOR_BPS", "CONSUMABLE_LIQUIDITY_BPS"];
  const expected = ["7250", "1250", "1000", "500"];
  for (let i = 0; i < split.length; i++) {
    if (env[split[i]] !== expected[i]) throw new Error("La distribución aprobada de ingresos de consumibles debe ser 72,5/12,5/10/5.");
  }
  if (!env.DEPLOYER_PRIVATE_KEY) throw new Error("Falta la cuenta operadora de prueba.");
  if (!env.ADMIN_OWNER_ADDRESS) throw new Error("Falta la billetera administradora individual.");
  if (!ethers.isAddress(env.ADMIN_OWNER_ADDRESS)) throw new Error("ADMIN_OWNER_ADDRESS no es una dirección válida.");
  for (const key of REQUIRED.filter(x => x.endsWith("_ADDRESS"))) {
    if (!ethers.isAddress(env[key]) || env[key] === ethers.ZeroAddress) throw new Error(key + " no es una dirección válida.");
  }
  return true;
}

function runHardhat(scriptName, env) {
  const command = process.platform === "win32" ? "npx.cmd" : "npx";
  const result = spawnSync(command, ["hardhat", "run", "scripts/" + scriptName, "--network", "worldchainSepolia"], {
    cwd: CONTRACTS_DIR, env, encoding: "utf8", maxBuffer: 16 * 1024 * 1024
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(scriptName + " terminó con error (" + result.status + "). No se repetirá automáticamente ninguna etapa.");
}

function saveState(state) {
  fs.mkdirSync(STATE_DIR, { recursive: true });
  const file = path.join(STATE_DIR, "season-" + state.seasonId + ".json");
  if (fs.existsSync(file)) throw new Error("Ya existe un registro local para esta temporada: " + file);
  fs.writeFileSync(file, JSON.stringify(state, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  return file;
}

async function main() {
  loadAdministratorConfig(process.env);
  requireConfiguration(process.env);
  const network = await ethers.provider.getNetwork();
  if (Number(network.chainId) !== 4801) throw new Error("Este proceso solo admite World Chain Sepolia. Mainnet está bloqueada.");
  const [operator] = await ethers.getSigners();
  if (!operator) throw new Error("No se encontró una cuenta operadora.");
  if (operator.address.toLowerCase() !== process.env.ADMIN_OWNER_ADDRESS.toLowerCase()) {
    throw new Error("Las primeras temporadas de prueba requieren una única billetera administradora EOA; la cuenta operadora debe ser esa misma billetera.");
  }
  if ((await ethers.provider.getCode(process.env.ADMIN_OWNER_ADDRESS)) !== "0x") {
    throw new Error("La administración Safe todavía no está habilitada. Para estas primeras pruebas debe usarse una billetera individual EOA.");
  }

  const manager = new ethers.Contract(process.env.SEASON_MANAGER_ADDRESS, MANAGER_ABI, ethers.provider);
  if ((await manager.owner()).toLowerCase() !== process.env.ADMIN_OWNER_ADDRESS.toLowerCase()) {
    throw new Error("La billetera administradora no es propietaria del SeasonManager.");
  }

  const plan = {
    network: "World Chain Sepolia",
    chainId: 4801,
    adminMode: "single-owner",
    adminOwner: process.env.ADMIN_OWNER_ADDRESS,
    operator: operator.address,
    durationDays: Number(process.env.SEASON_DURATION_DAYS),
    presaleDays: Number(process.env.PRESALE_DURATION_DAYS),
    presalePurpose: "parcel sales to build the season token pool liquidity",
    presaleContractSupport: "timestamp-driven",
    presaleEnabled: Number(process.env.PRESALE_DURATION_DAYS) > 0,
    pricesWld: {
      land: process.env.LAND_PRICE_WLD,
      avatar: process.env.COMBAT_AVATAR_PRICE_WLD,
      shield: process.env.SHIELD_PRICE_WLD,
      attackBoost: process.env.ATTACK_BOOST_PRICE_WLD
    },
    approvalRequired: true,
    salesOpen: false,
    productionStartsAtSeasonStart: true,
    presalePurchasesGenerateProduction: false
  };
  console.log("\nWORLD COLONIES · RESUMEN DE TEMPORADA\n" + JSON.stringify(plan, null, 2));

  if (process.env.CONFIRM_SEASON_ORCHESTRATION !== "YES") {
    console.log("\nVista previa únicamente. No se ha enviado ninguna transacción. Para ejecutar, el administrador debe aprobar expresamente la configuración y volver a iniciar el proceso.\n");
    return;
  }

  const beforeCount = await manager.seasonCount();
  if (beforeCount > 0n) {
    const previous = await manager.seasons(beforeCount);
    const latest = await ethers.provider.getBlock("latest");
    if (!latest || BigInt(previous.endTime) > BigInt(latest.timestamp)) {
      throw new Error("La temporada anterior todavía no terminó. No se puede preparar otra temporada.");
    }
    const [productionAddress, vaultAddress] = await Promise.all([
      manager.productionEngineForSeason(beforeCount), manager.prizeVaultForSeason(beforeCount)
    ]);
    if (productionAddress === ethers.ZeroAddress || vaultAddress === ethers.ZeroAddress) {
      throw new Error("La temporada anterior todavía no tiene módulos de cierre registrados.");
    }
    const production = new ethers.Contract(productionAddress, ["function productionFinalized() view returns(bool)"], ethers.provider);
    const vault = new ethers.Contract(vaultAddress, ["function seasonFinalized(uint256) view returns(bool)"], ethers.provider);
    const [productionFinalized, prizesFinalized] = await Promise.all([
      production.productionFinalized(), vault.seasonFinalized(beforeCount)
    ]);
    if (!productionFinalized || !prizesFinalized) {
      throw new Error("La temporada anterior todavía no terminó su liquidación y distribución de premios.");
    }
  }

  const childEnv = { ...process.env };
  try {
    runHardhat("create-season.js", childEnv);
  } catch (error) {
    const observedCount = await manager.seasonCount();
    if (observedCount === beforeCount + 1n) {
      const partialSeason = await manager.seasons(observedCount);
      const expected = [
        ethers.parseEther(process.env.LAND_PRICE_WLD),
        ethers.parseEther(process.env.COMBAT_AVATAR_PRICE_WLD),
        ethers.parseEther(process.env.SHIELD_PRICE_WLD),
        ethers.parseEther(process.env.ATTACK_BOOST_PRICE_WLD)
      ];
      const actual = await Promise.all([
        manager.landPriceOf(observedCount), manager.avatarPriceOf(observedCount),
        manager.shieldPriceOf(observedCount), manager.attackBoostPriceOf(observedCount)
      ]);
      const pricesMatch = actual.every((value, index) => value === expected[index]);
      const recovery = {
        ...plan, seasonId: observedCount.toString(), seasonToken: partialSeason.token,
        startTime: Number(partialSeason.startTime), endTime: Number(partialSeason.endTime),
        stage: pricesMatch ? "season-created-needs-module-preparation" : "season-created-price-configuration-incomplete",
        error: error.message, createdAt: new Date().toISOString(), salesOpen: false
      };
      const recoveryFile = saveState(recovery);
      console.error("Se detectó una creación parcial y se guardó su estado para evitar duplicados:", recoveryFile);
    }
    throw error;
  }
  const seasonId = await manager.seasonCount();
  if (seasonId !== beforeCount + 1n) throw new Error("La creación no produjo exactamente un nuevo ID de temporada. Se detiene sin repetir la operación.");
  const season = await manager.seasons(seasonId);
  if (season.token === ethers.ZeroAddress) throw new Error("La temporada creada no tiene token registrado.");

  const state = {
    ...plan,
    seasonId: seasonId.toString(),
    seasonToken: season.token,
    presaleStartTime: Number(await manager.presaleStartTimeOf(seasonId)),
    startTime: Number(season.startTime),
    endTime: Number(season.endTime),
    createdAt: new Date().toISOString(),
    stage: "season-created",
    salesOpen: false
  };
  const stateFile = saveState(state);
  console.log("Temporada creada y registrada localmente:", stateFile);

  childEnv.SEASON_ID = seasonId.toString();
  try {
    runHardhat("deploy-season-modules.js", childEnv);
  } catch (error) {
    state.stage = "module-preparation-incomplete";
    state.error = error.message;
    state.lastUpdatedAt = new Date().toISOString();
    fs.writeFileSync(stateFile, JSON.stringify(state, null, 2) + "\n", { mode: 0o600 });
    throw error;
  }
  state.stage = "modules-deployed-and-configured";
  state.completedAt = new Date().toISOString();
  fs.writeFileSync(stateFile, JSON.stringify(state, null, 2) + "\n", { mode: 0o600 });
  console.log("\nPreparación terminada. Las ventas siguen cerradas y no se abrirán automáticamente.\n");
}

main().catch(error => {
  console.error("No se completó la preparación de temporada:", error.shortMessage || error.message || error);
  process.exitCode = 1;
});
