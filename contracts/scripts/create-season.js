"use strict";

const { ethers } = require("hardhat");
const { validateAdminOwner, validateSafeController } = require("./admin-owner-validation");

const MANAGER_ABI = [
  "function owner() view returns(address)",
  "function seasonCount() view returns(uint256)",
  "function seasons(uint256) view returns(address token,uint64 startTime,uint64 endTime)",
  "function createSeason(string tokenName,string tokenSymbol,uint64 startTime,uint64 durationDays) returns(uint256 seasonId,address tokenAddress)",
  "function setSeasonPrices(uint256 seasonId,uint256 landPrice,uint256 avatarPrice,uint256 shieldPrice,uint256 attackBoostPrice)",
  "function setSeasonLandPresaleDuration(uint256 seasonId,uint64 durationSeconds)",
  "function landPriceOf(uint256) view returns(uint256)",
  "function avatarPriceOf(uint256) view returns(uint256)",
  "function shieldPriceOf(uint256) view returns(uint256)",
  "function attackBoostPriceOf(uint256) view returns(uint256)",
  "function landPresaleDuration(uint256) view returns(uint64)",
  "function landPresaleDurationConfigured(uint256) view returns(bool)"
];

function requiredEnv(name) {
  const value = process.env[name];
  if (value === undefined || value.trim() === "") {
    throw new Error(name + " es obligatorio: configurá explícitamente el parámetro de esta temporada.");
  }
  return value.trim();
}

async function main() {
  const network = await ethers.provider.getNetwork();
  const chainId = Number(network.chainId);
  if (chainId !== 480) throw new Error("La creación de temporadas está limitada a World Chain Mainnet (480).");
  if (process.env.ALLOW_WORLDCHAIN_MAINNET_DEPLOYMENT !== "YES" ||
      process.env.WORLDCHAIN_MAINNET_DEPLOYMENT_CONFIRMATION !== "WORLD-COLONIES-REAL-SEASON") {
    throw new Error("Mainnet bloqueada: faltan las dos confirmaciones explícitas de creación de temporada.");
  }

  const [operator] = await ethers.getSigners();
  const adminOwnerAddress = requiredEnv("ADMIN_OWNER_ADDRESS");
  const adminOwnerType = requiredEnv("ADMIN_OWNER_TYPE");
  const adminSafeAddress = requiredEnv("ADMIN_SAFE_ADDRESS");
  const adminSafeSignerAddress = requiredEnv("ADMIN_SAFE_SIGNER_ADDRESS");
  if (adminOwnerType !== "eoa") {
    throw new Error("ADMIN_OWNER_TYPE debe ser eoa. La Safe se valida por separado; no es la propietaria de SeasonManager.");
  }
  if (adminSafeSignerAddress.toLowerCase() !== adminOwnerAddress.toLowerCase()) {
    throw new Error("ADMIN_SAFE_SIGNER_ADDRESS debe coincidir con ADMIN_OWNER_ADDRESS.");
  }
  if (operator.address.toLowerCase() !== adminOwnerAddress.toLowerCase()) {
    throw new Error("La clave de operador debe corresponder a ADMIN_OWNER_ADDRESS, la EOA propietaria de los contratos.");
  }
  await validateAdminOwner({
    address: adminOwnerAddress,
    provider: ethers.provider,
    ethers,
    ownerType: "eoa"
  });
  const safeValidation = await validateSafeController({
    safeAddress: adminSafeAddress,
    expectedSigner: adminOwnerAddress,
    provider: ethers.provider,
    ethers
  });

  const managerAddress = requiredEnv("SEASON_MANAGER_ADDRESS");
  if (!ethers.isAddress(managerAddress) || (await ethers.provider.getCode(managerAddress)) === "0x") {
    throw new Error("SEASON_MANAGER_ADDRESS debe ser un contrato desplegado válido.");
  }
  const manager = new ethers.Contract(managerAddress, MANAGER_ABI, operator);
  const managerOwner = await manager.owner();
  if (managerOwner.toLowerCase() !== adminOwnerAddress.toLowerCase()) {
    throw new Error("SeasonManager debe pertenecer a ADMIN_OWNER_ADDRESS (EOA), no a la Safe.");
  }

  const count = await manager.seasonCount();
  const latest = await ethers.provider.getBlock("latest");
  if (!latest) throw new Error("No se pudo leer el último bloque.");

  const presaleDurationSeconds = BigInt(requiredEnv("LAND_PRESALE_DURATION_SECONDS"));
  const minimumSetupLeadSeconds = BigInt(process.env.MIN_SEASON_SETUP_LEAD_SECONDS || "86400");
  const configuredDelay = process.env.SEASON_START_DELAY_SECONDS;
  const delay = configuredDelay === undefined || configuredDelay.trim() === ""
    ? presaleDurationSeconds + minimumSetupLeadSeconds
    : BigInt(configuredDelay);
  if (presaleDurationSeconds < 0n || presaleDurationSeconds > 0xffffffffffffffffn) {
    throw new Error("LAND_PRESALE_DURATION_SECONDS debe ser un uint64 no negativo.");
  }
  if (minimumSetupLeadSeconds < 900n) {
    throw new Error("MIN_SEASON_SETUP_LEAD_SECONDS debe ser al menos 900 segundos.");
  }
  if (delay < presaleDurationSeconds + minimumSetupLeadSeconds) {
    throw new Error("SEASON_START_DELAY_SECONDS debe cubrir la preventa configurada más el margen de preparación.");
  }

  let presaleStartTime = BigInt(latest.timestamp) + delay - presaleDurationSeconds;
  if (count > 0n) {
    const previous = await manager.seasons(count);
    if (BigInt(previous.endTime) > presaleStartTime) presaleStartTime = BigInt(previous.endTime);
  }
  const startTime = presaleStartTime + presaleDurationSeconds;
  if (presaleStartTime < BigInt(latest.timestamp) || startTime > 0xffffffffffffffffn) {
    throw new Error("El calendario de preventa/inicio es inválido o excede uint64.");
  }

  const durationDays = BigInt(requiredEnv("SEASON_DURATION_DAYS"));
  if (durationDays < 1n || durationDays > 0xffffffffffffffffn / 86400n) {
    throw new Error("SEASON_DURATION_DAYS debe ser un entero positivo que quepa en el calendario uint64.");
  }
  const tokenName = requiredEnv("SEASON_TOKEN_NAME");
  const tokenSymbol = requiredEnv("SEASON_TOKEN_SYMBOL");
  const priceVariables = ["LAND_PRICE_WLD", "COMBAT_AVATAR_PRICE_WLD", "SHIELD_PRICE_WLD", "ATTACK_BOOST_PRICE_WLD"];
  const priceStrings = Object.fromEntries(priceVariables.map(name => [name, requiredEnv(name)]));
  const prices = {
    land: ethers.parseEther(priceStrings.LAND_PRICE_WLD),
    avatar: ethers.parseEther(priceStrings.COMBAT_AVATAR_PRICE_WLD),
    shield: ethers.parseEther(priceStrings.SHIELD_PRICE_WLD),
    boost: ethers.parseEther(priceStrings.ATTACK_BOOST_PRICE_WLD)
  };
  if (Object.values(prices).some(value => value <= 0n)) {
    throw new Error("Todos los precios de temporada deben ser mayores que cero.");
  }

  const seasonId = count + 1n;
  const createTx = await manager.createSeason(tokenName, tokenSymbol, startTime, durationDays);
  const createReceipt = await createTx.wait();
  const confirmedSeasonId = await manager.seasonCount();
  if (confirmedSeasonId !== seasonId) {
    throw new Error("La creación se confirmó, pero seasonCount no coincide con el ID esperado.");
  }
  const priceTx = await manager.setSeasonPrices(seasonId, prices.land, prices.avatar, prices.shield, prices.boost);
  const priceReceipt = await priceTx.wait();
  const presaleTx = await manager.setSeasonLandPresaleDuration(seasonId, presaleDurationSeconds);
  const presaleReceipt = await presaleTx.wait();

  const [season, configuredPrices, configuredPresale, presaleConfigured] = await Promise.all([
    manager.seasons(seasonId),
    Promise.all([
      manager.landPriceOf(seasonId), manager.avatarPriceOf(seasonId),
      manager.shieldPriceOf(seasonId), manager.attackBoostPriceOf(seasonId)
    ]),
    manager.landPresaleDuration(seasonId),
    manager.landPresaleDurationConfigured(seasonId)
  ]);
  if (configuredPrices.some((value, index) => value !== Object.values(prices)[index]) ||
      !presaleConfigured || BigInt(configuredPresale) !== presaleDurationSeconds) {
    throw new Error("La temporada se creó, pero la verificación on-chain de precios o preventa falló. No habilites ventas.");
  }

  console.log(JSON.stringify({
    chainId,
    adminOwner: adminOwnerAddress,
    adminSafe: safeValidation.address,
    seasonManager: managerAddress,
    seasonId: seasonId.toString(),
    tokenName,
    tokenSymbol,
    startTime: startTime.toString(),
    presaleStartTime: presaleStartTime.toString(),
    durationDays: durationDays.toString(),
    landPresaleDurationSeconds: presaleDurationSeconds.toString(),
    pricesWld: priceStrings,
    tokenAddress: season.token,
    transactionHashes: {
      createSeason: createReceipt.hash,
      setSeasonPrices: priceReceipt.hash,
      setSeasonLandPresaleDuration: presaleReceipt.hash
    },
    broadcast: true,
    adminMode: "controlling-eoa"
  }, null, 2));
  console.log("Temporada creada y verificada. Las ventas siguen cerradas; confirmá el token y configurá los módulos antes de abrirlas.");
}

main().catch(error => {
  console.error("No se creó la temporada:", error.shortMessage || error.message || error);
  process.exitCode = 1;
});
