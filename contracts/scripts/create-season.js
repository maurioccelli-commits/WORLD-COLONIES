"use strict";

const { ethers } = require("hardhat");

const MANAGER_ABI = [
  "function owner() view returns(address)",
  "function seasonCount() view returns(uint256)",
  "function seasons(uint256) view returns(address token,uint64 startTime,uint64 endTime)",
  "function createSeason(string tokenName,string tokenSymbol,uint64 startTime,uint64 durationDays,uint64 presaleDays) returns(uint256 seasonId,address tokenAddress)",
  "function setSeasonPrices(uint256 seasonId,uint256 landPrice,uint256 avatarPrice,uint256 shieldPrice,uint256 attackBoostPrice)"
];

async function main() {
  const network = await ethers.provider.getNetwork();
  if (Number(network.chainId) !== 4801) {
    throw new Error("Este flujo está limitado a World Chain Sepolia (4801). No envía transacciones a Mainnet.");
  }

  const [operator] = await ethers.getSigners();
  if (!operator) throw new Error("Falta DEPLOYER_PRIVATE_KEY.");
  const adminOwnerAddress = process.env.ADMIN_OWNER_ADDRESS || operator.address;
  if (!ethers.isAddress(adminOwnerAddress) || adminOwnerAddress.toLowerCase() !== operator.address.toLowerCase()) {
    throw new Error("Las primeras temporadas requieren que el operador sea la misma billetera EOA propietaria.");
  }

  const managerAddress = process.env.SEASON_MANAGER_ADDRESS;
  if (!managerAddress || !ethers.isAddress(managerAddress) || (await ethers.provider.getCode(managerAddress)) === "0x") {
    throw new Error("SEASON_MANAGER_ADDRESS debe ser un contrato desplegado.");
  }
  const manager = new ethers.Contract(managerAddress, MANAGER_ABI, operator);
  const managerOwner = await manager.owner();
  if (managerOwner.toLowerCase() !== adminOwnerAddress.toLowerCase()) {
    throw new Error("La SeasonManager no pertenece a la billetera EOA administradora.");
  }

  const count = await manager.seasonCount();
  const latest = await ethers.provider.getBlock("latest");
  if (!latest) throw new Error("No se pudo leer el último bloque.");
  const delay = BigInt(process.env.SEASON_START_DELAY_SECONDS || "86400");
  if (delay < 3600n) throw new Error("SEASON_START_DELAY_SECONDS debe ser al menos 3600 segundos.");
  const presaleDays = BigInt(process.env.PRESALE_DURATION_DAYS ?? "3");
  if (presaleDays < 0n || presaleDays > 30n) throw new Error("PRESALE_DURATION_DAYS debe ser un entero entre 0 y 30.");
  let startTime = BigInt(latest.timestamp) + delay + presaleDays * 86400n;
  if (count > 0n) {
    const previous = await manager.seasons(count);
    if (BigInt(previous.endTime) + presaleDays * 86400n > startTime) {
      startTime = BigInt(previous.endTime) + presaleDays * 86400n;
    }
  }
  if (startTime > 0xffffffffffffffffn) throw new Error("La fecha de inicio excede el límite uint64.");

  if (!process.env.SEASON_DURATION_DAYS) throw new Error("SEASON_DURATION_DAYS debe ser elegido explícitamente por el administrador.");
  const durationDays = BigInt(process.env.SEASON_DURATION_DAYS);
  if (durationDays < 1n || durationDays > 0xffffffffffffffffn / 86400n) {
    throw new Error("SEASON_DURATION_DAYS debe ser un entero positivo que quepa en el calendario uint64.");
  }

  const seasonId = count + 1n;
  const tokenName = process.env.SEASON_TOKEN_NAME || "WORLD COLONIES Season " + seasonId;
  const tokenSymbol = process.env.SEASON_TOKEN_SYMBOL || "WC-S" + seasonId;
  const priceNames = ["LAND_PRICE_WLD", "COMBAT_AVATAR_PRICE_WLD", "SHIELD_PRICE_WLD", "ATTACK_BOOST_PRICE_WLD"];
  for (const name of priceNames) if (!process.env[name]) throw new Error(name + " debe ser elegido explícitamente por el administrador.");
  const prices = {
    land: ethers.parseEther(process.env.LAND_PRICE_WLD),
    avatar: ethers.parseEther(process.env.COMBAT_AVATAR_PRICE_WLD),
    shield: ethers.parseEther(process.env.SHIELD_PRICE_WLD),
    boost: ethers.parseEther(process.env.ATTACK_BOOST_PRICE_WLD)
  };
  if (Object.values(prices).some(value => value <= 0n)) throw new Error("Todos los precios de temporada deben ser mayores que cero.");
  if (!tokenName.trim() || !tokenSymbol.trim()) throw new Error("El nombre y símbolo de la temporada no pueden estar vacíos.");

  const tx = await manager.createSeason(tokenName, tokenSymbol, startTime, durationDays, presaleDays);
  const receipt = await tx.wait();
  const confirmedSeasonId = await manager.seasonCount();
  if (confirmedSeasonId !== seasonId) throw new Error("El ID creado no coincide con el ID esperado; revisar antes de continuar.");
  const priceTx = await manager.setSeasonPrices(confirmedSeasonId, prices.land, prices.avatar, prices.shield, prices.boost);
  const priceReceipt = await priceTx.wait();
  const presaleStartTime = startTime - presaleDays * 86400n;
  console.log(JSON.stringify({
    chainId: 4801, adminOwner: adminOwnerAddress, seasonManager: managerAddress,
    seasonId: confirmedSeasonId.toString(), tokenName, tokenSymbol,
    presaleStartTime: presaleStartTime.toString(), presaleDays: presaleDays.toString(),
    startTime: startTime.toString(), durationDays: durationDays.toString(),
    pricesWld: { land: process.env.LAND_PRICE_WLD, avatar: process.env.COMBAT_AVATAR_PRICE_WLD, shield: process.env.SHIELD_PRICE_WLD, attackBoost: process.env.ATTACK_BOOST_PRICE_WLD },
    transactionHash: receipt.hash, priceConfigurationTransactionHash: priceReceipt.hash,
    broadcast: true, adminMode: "EOA"
  }, null, 2));
  console.log("Temporada creada por la billetera EOA administradora. Confirmá el token, ID, calendario y precios antes de preparar sus módulos.");
}

main().catch(error => {
  console.error("No se pudo crear la temporada:", error.shortMessage || error.message || error);
  process.exitCode = 1;
});
