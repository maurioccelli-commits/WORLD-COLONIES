"use strict";

const { ethers } = require("ethers");

const WORLD_CHAIN_ID = 480n;
const FEE_INTERVAL_SECONDS = 24 * 60 * 60;

function isCollectionDue(lastCollection, now) {
  const last = BigInt(lastCollection);
  return last === 0n || BigInt(now) >= last + BigInt(FEE_INTERVAL_SECONDS);
}

function parseManagerAddresses(raw) {
  const addresses = String(raw ?? "").split(",").map(value => value.trim()).filter(Boolean);
  if (addresses.length === 0) throw new Error("At least one SeasonLiquidityManager address is required.");
  const normalized = addresses.map(value => value.toLowerCase());
  if (new Set(normalized).size !== normalized.length) throw new Error("Duplicate SeasonLiquidityManager address configured.");
  return addresses;
}

const ABI = [
  "function creatorTreasury() view returns(address)",
  "function feeAutomationKeeper() view returns(address)",
  "function lastFeeCollectionAt() view returns(uint64)",
  "function collectDailyFees(uint256 minWldOut,uint256 deadline) returns(uint256 wldFeesCollected,uint256 seasonTokenFeesCollected,uint256 wldFromSwap)",
  "event DailyLiquidityFeesSettled(uint256 indexed seasonId,uint256 indexed timestamp,uint256 wldFeesCollected,uint256 seasonTokenFeesCollected,uint256 wldFromSwap,uint256 wldTransferred)"
];

async function main() {
  const rpcUrl = process.env.WORLDCHAIN_RPC_URL;
  const managerAddresses = parseManagerAddresses(
    process.env.SEASON_LIQUIDITY_MANAGER_ADDRESSES || process.env.SEASON_LIQUIDITY_MANAGER_ADDRESS
  );
  const keeperKey = process.env.SEASON_LP_FEE_KEEPER_PRIVATE_KEY;
  const expectedKeeper = process.env.SEASON_LP_FEE_KEEPER_ADDRESS;
  if (!rpcUrl || !keeperKey || !expectedKeeper) {
    throw new Error("Missing WORLDCHAIN_RPC_URL, SEASON_LP_FEE_KEEPER_PRIVATE_KEY or SEASON_LP_FEE_KEEPER_ADDRESS.");
  }
  if (!ethers.isAddress(expectedKeeper)) throw new Error("Invalid keeper address.");
  for (const address of managerAddresses) {
    if (!ethers.isAddress(address)) throw new Error("Invalid SeasonLiquidityManager address: " + address);
  }

  const provider = new ethers.JsonRpcProvider(rpcUrl);
  try {
    const network = await provider.getNetwork();
    if (network.chainId !== WORLD_CHAIN_ID) throw new Error("LP fee automation is restricted to World Chain Mainnet (480).");
    const signer = new ethers.Wallet(keeperKey, provider);
    if (signer.address.toLowerCase() !== expectedKeeper.toLowerCase()) {
      throw new Error("Keeper signer does not match SEASON_LP_FEE_KEEPER_ADDRESS.");
    }

    const slippageRaw = process.env.SEASON_LP_FEE_MAX_SLIPPAGE_BPS;
    if (!/^\d+$/.test(String(slippageRaw ?? ""))) {
      throw new Error("SEASON_LP_FEE_MAX_SLIPPAGE_BPS must be explicitly configured as an integer from 0 to 9999.");
    }
    const slippageBps = BigInt(slippageRaw);
    if (slippageBps < 0n || slippageBps >= 10_000n) throw new Error("SEASON_LP_FEE_MAX_SLIPPAGE_BPS must be between 0 and 9999.");

    const results = [];
    const failures = [];
    for (const managerAddress of managerAddresses) {
      try {
        if ((await provider.getCode(managerAddress)) === "0x") {
          throw new Error("SeasonLiquidityManager has no code at the configured address.");
        }
        const manager = new ethers.Contract(managerAddress, ABI, signer);
        const [configuredKeeper, creatorTreasury, lastCollection, latest] = await Promise.all([
          manager.feeAutomationKeeper(),
          manager.creatorTreasury(),
          manager.lastFeeCollectionAt(),
          provider.getBlock("latest")
        ]);
        if (configuredKeeper.toLowerCase() !== signer.address.toLowerCase()) {
          throw new Error("Signer is not the on-chain configured LP fee automation keeper.");
        }
        if (creatorTreasury === ethers.ZeroAddress) throw new Error("Creator treasury is not configured on-chain.");

        const now = BigInt(latest.timestamp);
        const nextCollection = BigInt(lastCollection) + BigInt(FEE_INTERVAL_SECONDS);
        if (!isCollectionDue(lastCollection, now)) {
          results.push({ managerAddress, status: "not-due", nextCollectionAt: nextCollection.toString() });
          continue;
        }

        const deadline = now + 180n;
        const preview = await manager.collectDailyFees.staticCall(1n, deadline);
        const quotedWldFromSwap = BigInt(preview[2]);
        const minWldOut = quotedWldFromSwap === 0n
          ? 0n
          : quotedWldFromSwap * (10_000n - slippageBps) / 10_000n;
        if (quotedWldFromSwap > 0n && minWldOut === 0n) {
          throw new Error("Configured slippage would allow a zero-WLD minimum output.");
        }
        const tx = await manager.collectDailyFees(minWldOut, deadline);
        const receipt = await tx.wait();
        if (!receipt || receipt.status !== 1) throw new Error("Daily LP fee settlement transaction did not succeed.");
        const parsed = receipt.logs.map(log => {
          try { return manager.interface.parseLog(log); } catch { return null; }
        }).find(event => event && event.name === "DailyLiquidityFeesSettled");
        if (!parsed) throw new Error("Transaction succeeded but DailyLiquidityFeesSettled event was not found.");
        results.push({
          managerAddress,
          status: "settled",
          transactionHash: receipt.hash,
          creatorTreasury,
          wldFeesCollected: parsed.args.wldFeesCollected.toString(),
          seasonTokenFeesCollected: parsed.args.seasonTokenFeesCollected.toString(),
          wldFromSwap: parsed.args.wldFromSwap.toString(),
          wldTransferred: parsed.args.wldTransferred.toString(),
          minWldOut: minWldOut.toString(),
          maxSlippageBps: slippageBps.toString()
        });
      } catch (error) {
        failures.push({ managerAddress, error: error.shortMessage || error.message || String(error) });
      }
    }

    console.log(JSON.stringify({ network: "World Chain Mainnet", keeper: signer.address, results, failures }, null, 2));
    if (failures.length > 0) throw new Error(failures.length + " LP fee manager(s) failed; see per-manager results above.");
  } finally {
    await provider.destroy();
  }
}
if (require.main === module) {
  main().catch(error => {
    process.stderr.write("LP fee keeper error: " + error.message + "\n");
    process.exitCode = 1;
  });
}

module.exports = { FEE_INTERVAL_SECONDS, isCollectionDue, parseManagerAddresses };
