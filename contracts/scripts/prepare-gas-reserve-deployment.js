"use strict";

const { getAddress, parseEther, parseUnits } = require("ethers");

function required(name) {
  const value = process.env[name];
  if (value === undefined || value === "") throw new Error(name + " is required.");
  return value;
}

function usdTwoToWei(ethUsdPrice) {
  const price18 = parseUnits(String(ethUsdPrice), 18);
  if (price18 <= 0n) throw new Error("ETH_USD_PRICE_USD must be greater than zero.");
  return parseUnits("2", 18) * 10n ** 18n / price18;
}

function buildConstructorArgs(env = process.env) {
  const price = env.ETH_USD_PRICE_USD;
  if (!price) throw new Error("ETH_USD_PRICE_USD is required (trusted quote at preparation time).");
  const minimumWei = usdTwoToWei(price);
  const targetWei = parseEther(requiredFrom(env, "GAS_RESERVE_TARGET_ETH"));
  const maxPerRefill = parseEther(requiredFrom(env, "GAS_RESERVE_MAX_WLD_PER_REFILL"));
  const maxPerDay = parseEther(requiredFrom(env, "GAS_RESERVE_MAX_WLD_PER_DAY"));
  const cooldown = BigInt(requiredFrom(env, "GAS_RESERVE_COOLDOWN_SECONDS"));
  if (minimumWei === 0n || targetWei <= minimumWei || maxPerRefill <= 0n ||
      maxPerDay < maxPerRefill || cooldown <= 0n) {
    throw new Error("Invalid GasReserve thresholds or limits.");
  }
  const args = [
    getAddress(requiredFrom(env, "ADMIN_SAFE_ADDRESS")),
    getAddress(requiredFrom(env, "WLD_TOKEN_ADDRESS")),
    getAddress(requiredFrom(env, "DEVELOPMENT_TREASURY_ADDRESS")),
    getAddress(requiredFrom(env, "OPERATOR_ADDRESS")),
    getAddress(requiredFrom(env, "KEEPER_ADDRESS")),
    getAddress(requiredFrom(env, "GAS_RESERVE_ADAPTER_ADDRESS")),
    minimumWei,
    targetWei,
    maxPerRefill,
    maxPerDay,
    cooldown
  ];
  return { args, minimumWei, targetWei, ethUsdPrice: String(price) };
}

function requiredFrom(env, name) {
  const value = env[name];
  if (value === undefined || value === "") throw new Error(name + " is required.");
  return value;
}

function main() {
  const prepared = buildConstructorArgs();
  const output = {
    chainId: 480,
    note: "Preparation only. The USD 2 quote is converted once into a fixed wei threshold; no runtime oracle is configured. Review all constructor arguments before deployment.",
    ethUsdQuoteAtPreparation: prepared.ethUsdPrice,
    minimumOperatorEthWei: prepared.minimumWei.toString(),
    targetOperatorEthWei: prepared.targetWei.toString(),
    constructorArgs: prepared.args.map(value => typeof value === "bigint" ? value.toString() : value)
  };
  process.stdout.write(JSON.stringify(output, null, 2) + "\n");
}

if (require.main === module) {
  try { main(); }
  catch (error) {
    process.stderr.write(error.message + "\n");
    process.exitCode = 1;
  }
}

module.exports = { usdTwoToWei, buildConstructorArgs };
