"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { ethers } = require("hardhat");
const { createSafeBatch, createSafeTransaction } = require("./safe-transaction-builder");

const SAFE_ABI = [
  "function getOwners() view returns(address[])",
  "function getThreshold() view returns(uint256)",
  "function getModulesPaginated(address,uint256) view returns(address[],address)"
];
const MANAGER_ABI = [
  "function owner() view returns(address)",
  "function seasonCount() view returns(uint256)",
  "function seasons(uint256) view returns(address token,uint64 startTime,uint64 endTime)",
  "function createSeason(string tokenName,string tokenSymbol,uint64 startTime,uint64 durationDays) returns(uint256 seasonId,address tokenAddress)",
  "function setSeasonPrices(uint256 seasonId,uint256 landPrice,uint256 avatarPrice,uint256 shieldPrice,uint256 attackBoostPrice)",
  "function setSeasonLandPresaleDuration(uint256 seasonId,uint64 durationSeconds)"
];

async function assertSafe(provider, safeAddress) {
  if ((await provider.getCode(safeAddress)) === "0x") throw new Error("La dirección configurada para la Safe no tiene código de contrato.");
  const safe = new ethers.Contract(safeAddress, SAFE_ABI, provider);
  let owners, threshold, modules;
  try {
    [owners, threshold] = await Promise.all([safe.getOwners(), safe.getThreshold()]);
    [modules] = await safe.getModulesPaginated("0x0000000000000000000000000000000000000001", 10);
  } catch {
    throw new Error("La dirección configurada no responde como una Safe compatible.");
  }
  if (owners.length < 1 || new Set(owners.map(owner => owner.toLowerCase())).size !== owners.length || BigInt(threshold) < 1n || BigInt(threshold) > BigInt(owners.length)) {
    throw new Error("La Safe debe tener propietarios únicos y un umbral válido entre 1 y el total de propietarios.");
  }
  if (modules.length !== 0) throw new Error("La Safe tiene módulos habilitados. Se detiene el proceso para revisión de seguridad.");
}

function writeBatch(batch, defaultName) {
  const output = process.env.SAFE_BATCH_OUTPUT
    ? path.resolve(process.env.SAFE_BATCH_OUTPUT)
    : path.join(__dirname, "..", "safe-batches", defaultName);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, JSON.stringify(batch, null, 2) + "\n", { flag: "wx" });
  console.log("Archivo Safe Transaction Builder creado:", output);
}

async function main() {
  const network = await ethers.provider.getNetwork();
  const chainId = Number(network.chainId);
  const publicWorldChainMainnet = chainId === 480;
  if (chainId !== 480) throw new Error("La creación de temporadas está limitada a World Chain Mainnet (480).");
  if (publicWorldChainMainnet &&
      (process.env.ALLOW_WORLDCHAIN_MAINNET_DEPLOYMENT !== "YES" ||
       process.env.WORLDCHAIN_MAINNET_DEPLOYMENT_CONFIRMATION !== "WORLD-COLONIES-REAL-SEASON")) {
    throw new Error("Mainnet bloqueada: faltan las dos confirmaciones explícitas de despliegue.");
  }

  const [operator] = await ethers.getSigners();
  if (publicWorldChainMainnet && !process.env.ADMIN_OWNER_ADDRESS) {
    throw new Error("World Chain Mainnet requires explicit ADMIN_OWNER_ADDRESS; refusing to fall back to the deployer.");
  }
  const adminOwnerAddress = process.env.ADMIN_OWNER_ADDRESS || operator.address;
  const adminOwnerType = process.env.ADMIN_OWNER_TYPE || "auto";
  if (publicWorldChainMainnet && !["safe", "smart-account"].includes(adminOwnerType)) {
    throw new Error("World Chain Mainnet season creation requires ADMIN_OWNER_TYPE=safe or smart-account.");
  }
  const managerAddress = process.env.SEASON_MANAGER_ADDRESS;
  for (const [name, address] of [["ADMIN_OWNER_ADDRESS", adminOwnerAddress], ["SEASON_MANAGER_ADDRESS", managerAddress]]) {
    if (!address || !ethers.isAddress(address)) throw new Error(name + " debe ser una dirección EVM válida.");
    if ((await ethers.provider.getCode(address)) === "0x") {
      if (name === "SEASON_MANAGER_ADDRESS") throw new Error(name + " no tiene código desplegado.");
    }
  }
  const manager = new ethers.Contract(managerAddress, MANAGER_ABI, ethers.provider);
  const managerOwner = await manager.owner();
  if (managerOwner.toLowerCase() !== adminOwnerAddress.toLowerCase()) {
    throw new Error("La SeasonManager no pertenece a ADMIN_OWNER_ADDRESS.");
  }
  const ownerCode = await ethers.provider.getCode(adminOwnerAddress);
  const ownerIsSafe = ownerCode !== "0x" && adminOwnerType === "safe";
  if (publicWorldChainMainnet && adminOwnerType === "smart-account") {
    if (ownerCode === "0x") throw new Error("La Smart Account administradora no tiene bytecode en World Chain Mainnet.");
    // ERC-4337 World App Smart Accounts must be operated from the authenticated MiniKit flow.
    throw new Error("La Smart Account ERC-4337 debe firmar desde el flujo autenticado de World App/MiniKit.");
  }
  if (publicWorldChainMainnet && !ownerIsSafe) throw new Error("La administración Mainnet requiere una Safe desplegada y verificada.");
  if (ownerIsSafe) await assertSafe(ethers.provider, adminOwnerAddress);
  else if (operator.address.toLowerCase() !== adminOwnerAddress.toLowerCase()) {
    throw new Error("Para administración individual, conectá la cuenta propietaria indicada por ADMIN_OWNER_ADDRESS.");
  }

  const count = await manager.seasonCount();
  const latest = await ethers.provider.getBlock("latest");
  if (!latest) throw new Error("No se pudo leer el último bloque.");
  if (process.env.LAND_PRESALE_DURATION_SECONDS === undefined || process.env.LAND_PRESALE_DURATION_SECONDS.trim() === "") {
    throw new Error("LAND_PRESALE_DURATION_SECONDS es obligatorio: configurá explícitamente la duración de preventa de esta temporada.");
  }
  const presaleDurationSeconds = BigInt(process.env.LAND_PRESALE_DURATION_SECONDS);
  const configurationLeadSeconds = presaleDurationSeconds;
  const minimumSetupLeadSeconds = BigInt(process.env.MIN_SEASON_SETUP_LEAD_SECONDS || "3600");
  const delay = BigInt(process.env.SEASON_START_DELAY_SECONDS || (configurationLeadSeconds + minimumSetupLeadSeconds).toString());
  if (presaleDurationSeconds < 0n || presaleDurationSeconds > 0xffffffffffffffffn) throw new Error("LAND_PRESALE_DURATION_SECONDS debe ser un uint64 no negativo.");
  if (minimumSetupLeadSeconds < 900n) throw new Error("MIN_SEASON_SETUP_LEAD_SECONDS debe ser al menos 900 segundos.");
  if (delay < configurationLeadSeconds + minimumSetupLeadSeconds) {
    throw new Error("SEASON_START_DELAY_SECONDS debe cubrir la duración de preventa configurada para esta temporada, más el margen de preparación.");
  }
  let startTime = BigInt(latest.timestamp) + delay;
  if (count > 0n) {
    const previous = await manager.seasons(count);
    if (BigInt(previous.endTime) > startTime) startTime = BigInt(previous.endTime);
  }
  if (startTime > 0xffffffffffffffffn) throw new Error("La fecha de inicio excede el límite uint64.");

  if (process.env.SEASON_DURATION_DAYS === undefined || process.env.SEASON_DURATION_DAYS.trim() === "") throw new Error("SEASON_DURATION_DAYS es obligatorio: configurá explícitamente la duración de esta temporada.");
  const durationDays = BigInt(process.env.SEASON_DURATION_DAYS);
  if (durationDays < 1n || durationDays > 0xffffffffffffffffn / 86400n) throw new Error("SEASON_DURATION_DAYS debe ser un entero positivo que quepa en el calendario uint64.");
  const seasonId = count + 1n;
  const tokenName = process.env.SEASON_TOKEN_NAME || "WORLD COLONIES Season " + seasonId;
  const tokenSymbol = process.env.SEASON_TOKEN_SYMBOL || "WC-S" + seasonId;
  const priceVariables = ["LAND_PRICE_WLD", "COMBAT_AVATAR_PRICE_WLD", "SHIELD_PRICE_WLD", "ATTACK_BOOST_PRICE_WLD"];
  for (const name of priceVariables) {
    if (process.env[name] === undefined || process.env[name].trim() === "") throw new Error(name + " es obligatorio: configurá explícitamente el precio de esta temporada.");
  }
  const prices = {
    land: ethers.parseEther(process.env.LAND_PRICE_WLD),
    avatar: ethers.parseEther(process.env.COMBAT_AVATAR_PRICE_WLD),
    shield: ethers.parseEther(process.env.SHIELD_PRICE_WLD),
    boost: ethers.parseEther(process.env.ATTACK_BOOST_PRICE_WLD)
  };
  if (Object.values(prices).some(value => value <= 0n)) throw new Error("Todos los precios de temporada deben ser mayores que cero.");
  if (!tokenName.trim() || !tokenSymbol.trim()) throw new Error("El nombre y símbolo de la temporada no pueden estar vacíos.");

  if (!ownerIsSafe) {
    const tx = await manager.connect(operator).createSeason(tokenName, tokenSymbol, startTime, durationDays);
    const receipt = await tx.wait();
    const confirmedSeasonId = await manager.seasonCount();
    const priceTx = await manager.connect(operator).setSeasonPrices(confirmedSeasonId, prices.land, prices.avatar, prices.shield, prices.boost);
    const priceReceipt = await priceTx.wait();
    const presaleTx = await manager.connect(operator).setSeasonLandPresaleDuration(confirmedSeasonId, presaleDurationSeconds);
    const presaleReceipt = await presaleTx.wait();
    console.log(JSON.stringify({
      chainId, adminOwner: adminOwnerAddress, seasonManager: managerAddress,
      seasonId: confirmedSeasonId.toString(), tokenName, tokenSymbol,
      startTime: startTime.toString(), durationDays: durationDays.toString(),
      landPresaleDurationSeconds: presaleDurationSeconds.toString(),
      pricesWld: { land: process.env.LAND_PRICE_WLD, avatar: process.env.COMBAT_AVATAR_PRICE_WLD, shield: process.env.SHIELD_PRICE_WLD, attackBoost: process.env.ATTACK_BOOST_PRICE_WLD },
      transactionHash: receipt.hash, priceConfigurationTransactionHash: priceReceipt.hash, presaleConfigurationTransactionHash: presaleReceipt.hash,
      broadcast: true, adminMode: "single-owner"
    }, null, 2));
    console.log("Temporada creada por la billetera administradora. Confirmá el token y el ID en cadena antes de preparar sus módulos.");
  } else {
    const creatorAddress = process.env.SAFE_TX_CREATOR_ADDRESS || "";
    const batch = createSafeBatch({
      chainId,
      safeAddress: adminOwnerAddress,
      creatorAddress,
      name: "WORLD COLONIES · Crear temporada " + seasonId,
      description: "Crear temporada y configurar duración, preventa y precios por temporada. Revisar todos los parámetros antes de solicitar firmas.",
      transactions: [
        createSafeTransaction(managerAddress, new ethers.Interface(MANAGER_ABI), "createSeason", [tokenName, tokenSymbol, startTime.toString(), durationDays.toString()]),
        createSafeTransaction(managerAddress, new ethers.Interface(MANAGER_ABI), "setSeasonPrices", [seasonId.toString(), prices.land.toString(), prices.avatar.toString(), prices.shield.toString(), prices.boost.toString()]),
        createSafeTransaction(managerAddress, new ethers.Interface(MANAGER_ABI), "setSeasonLandPresaleDuration", [seasonId.toString(), presaleDurationSeconds.toString()])
      ]
    });
    writeBatch(batch, "create-season-" + seasonId + ".json");
    console.log(JSON.stringify({
      chainId, safe: adminOwnerAddress, seasonManager: managerAddress,
      proposedSeasonId: seasonId.toString(), tokenName, tokenSymbol,
      startTime: startTime.toString(), startTimeUtc: new Date(Number(startTime) * 1000).toISOString(),
      durationDays: durationDays.toString(),
      landPresaleDurationSeconds: presaleDurationSeconds.toString(),
      pricesWld: { land: process.env.LAND_PRICE_WLD || "1", avatar: process.env.COMBAT_AVATAR_PRICE_WLD || "2.5", shield: process.env.SHIELD_PRICE_WLD || "0.05", attackBoost: process.env.ATTACK_BOOST_PRICE_WLD || "0.05" },
      transactionCount: 3, broadcast: false
    }, null, 2));
    console.log("IMPORTANTE: este script NO crea la temporada. Importá el JSON en la Safe, revisá la llamada y ejecutá con el umbral configurado. Después confirmá en cadena el seasonId y el token antes de desplegar módulos.");
  }
}

main().catch(error => {
  console.error("No se generó el lote de creación:", error.shortMessage || error.message || error);
  process.exitCode = 1;
});
