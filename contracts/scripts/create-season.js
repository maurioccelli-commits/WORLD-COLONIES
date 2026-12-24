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
  "function createSeason(string tokenName,string tokenSymbol,uint64 startTime,uint64 durationDays) returns(uint256 seasonId,address tokenAddress)"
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
  if (owners.length !== 3 || new Set(owners.map(owner => owner.toLowerCase())).size !== 3 || BigInt(threshold) !== 2n) {
    throw new Error("La Safe debe tener exactamente 3 firmantes distintos y umbral 2.");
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
  if (Number(network.chainId) !== 4801) {
    throw new Error("Este preparador solo consulta World Chain Sepolia (4801). No envía transacciones y no permite Mainnet.");
  }

  const [operator] = await ethers.getSigners();
  const adminOwnerAddress = process.env.ADMIN_OWNER_ADDRESS || operator.address;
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
  const ownerIsSafe = ownerCode !== "0x";
  if (ownerIsSafe) await assertSafe(ethers.provider, adminOwnerAddress);
  else if (operator.address.toLowerCase() !== adminOwnerAddress.toLowerCase()) {
    throw new Error("Para administración individual, conectá la cuenta propietaria indicada por ADMIN_OWNER_ADDRESS.");
  }

  const count = await manager.seasonCount();
  const latest = await ethers.provider.getBlock("latest");
  if (!latest) throw new Error("No se pudo leer el último bloque.");
  const delay = BigInt(process.env.SEASON_START_DELAY_SECONDS || "86400");
  if (delay < 3600n) throw new Error("SEASON_START_DELAY_SECONDS debe ser al menos 3600 segundos.");
  let startTime = BigInt(latest.timestamp) + delay;
  if (count > 0n) {
    const previous = await manager.seasons(count);
    if (BigInt(previous.endTime) > startTime) startTime = BigInt(previous.endTime);
  }
  if (startTime > 0xffffffffffffffffn) throw new Error("La fecha de inicio excede el límite uint64.");

  const durationDays = BigInt(process.env.SEASON_DURATION_DAYS || "15");\n  if (durationDays < 1n || durationDays > 0xffffffffffffffffn / 86400n) throw new Error("SEASON_DURATION_DAYS debe ser un entero positivo que quepa en el calendario uint64.");\n  const seasonId = count + 1n;
  const tokenName = process.env.SEASON_TOKEN_NAME || "WORLD COLONIES Season " + seasonId;
  const tokenSymbol = process.env.SEASON_TOKEN_SYMBOL || "WC-S" + seasonId;
  if (!tokenName.trim() || !tokenSymbol.trim()) throw new Error("El nombre y símbolo de la temporada no pueden estar vacíos.");

  if (!ownerIsSafe) {
    const tx = await manager.connect(operator).createSeason(tokenName, tokenSymbol, startTime, durationDays);
    const receipt = await tx.wait();
    const confirmedSeasonId = await manager.seasonCount();
    console.log(JSON.stringify({
      chainId: 4801, adminOwner: adminOwnerAddress, seasonManager: managerAddress,
      seasonId: confirmedSeasonId.toString(), tokenName, tokenSymbol,
      startTime: startTime.toString(), transactionHash: receipt.hash,
      broadcast: true, adminMode: "single-owner"
    }, null, 2));
    console.log("Temporada creada por la billetera administradora. Confirmá el token y el ID en cadena antes de preparar sus módulos.");
  } else {
    const creatorAddress = process.env.SAFE_TX_CREATOR_ADDRESS || "";
    const batch = createSafeBatch({
      chainId: 4801,
      safeAddress: adminOwnerAddress,
      creatorAddress,
      name: "WORLD COLONIES · Crear temporada " + seasonId,
      description: "Única operación: SeasonManager.createSeason. Revisar nombre, símbolo y timestamp antes de solicitar las dos firmas.",
      transactions: [createSafeTransaction(managerAddress, new ethers.Interface(MANAGER_ABI), "createSeason", [tokenName, tokenSymbol, startTime.toString(), durationDays.toString()])]
    });
    writeBatch(batch, "create-season-" + seasonId + ".json");
    console.log(JSON.stringify({
      chainId: 4801, safe: adminOwnerAddress, seasonManager: managerAddress,
      proposedSeasonId: seasonId.toString(), tokenName, tokenSymbol,
      startTime: startTime.toString(), startTimeUtc: new Date(Number(startTime) * 1000).toISOString(),
      transactionCount: 1, broadcast: false
    }, null, 2));
    console.log("IMPORTANTE: este script NO crea la temporada. Importá el JSON en la Safe, revisá la llamada y ejecutá con el umbral configurado. Después confirmá en cadena el seasonId y el token antes de desplegar módulos.");
  }
}

main().catch(error => {
  console.error("No se generó el lote de creación:", error.shortMessage || error.message || error);
  process.exitCode = 1;
});
