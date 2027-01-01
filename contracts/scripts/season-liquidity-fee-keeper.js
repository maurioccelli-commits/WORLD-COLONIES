"use strict";

const { ethers } = require("ethers");

const WORLD_CHAIN_ID = 480n;
const FEE_INTERVAL_SECONDS = 24 * 60 * 60;

function isCollectionDue(lastCollection, now) {
  const last = BigInt(lastCollection);
  return last === 0n || BigInt(now) >= last + BigInt(FEE_INTERVAL_SECONDS);
}
const ABI = [
  "function creatorTreasury() view returns(address)",
  "function feeAutomationKeeper() view returns(address)",
  "function lastFeeCollectionAt() view returns(uint64)",
  "function collectDailyFees(uint256 deadline) returns(uint256 wldFeesCollected,uint256 seasonTokenFeesCollected,uint256 wldFromSwap)",
  "event DailyLiquidityFeesSettled(uint256 indexed seasonId,uint256 indexed timestamp,uint256 wldFeesCollected,uint256 seasonTokenFeesCollected,uint256 wldFromSwap,uint256 wldTransferred)"
];

async function main() {
  const rpcUrl = process.env.WORLDCHAIN_RPC_URL;
  const managerAddress = process.env.SEASON_LIQUIDITY_MANAGER_ADDRESS;
  const keeperKey = process.env.SEASON_LP_FEE_KEEPER_PRIVATE_KEY;
  const expectedKeeper = process.env.SEASON_LP_FEE_KEEPER_ADDRESS;
  if (!rpcUrl || !managerAddress || !keeperKey || !expectedKeeper) {
    throw new Error("Missing WORLDCHAIN_RPC_URL, SEASON_LIQUIDITY_MANAGER_ADDRESS, SEASON_LP_FEE_KEEPER_PRIVATE_KEY or SEASON_LP_FEE_KEEPER_ADDRESS.");
  }
  if (!ethers.isAddress(managerAddress) || !ethers.isAddress(expectedKeeper)) throw new Error("Invalid manager or keeper address.");

  const provider = new ethers.JsonRpcProvider(rpcUrl);
  try {
    const network = await provider.getNetwork();
    if (network.chainId !== WORLD_CHAIN_ID) throw new Error("LP fee automation is restricted to World Chain Mainnet (480).");
    const signer = new ethers.Wallet(keeperKey, provider);
    if (signer.address.toLowerCase() !== expectedKeeper.toLowerCase()) {
      throw new Error("Keeper signer does not match SEASON_LP_FEE_KEEPER_ADDRESS.");
    }
    if ((await provider.getCode(managerAddress)) === "0x") throw new Error("SeasonLiquidityManager has no code at the configured address.");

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
      console.log(JSON.stringify({ status: "not-due", nextCollectionAt: nextCollection.toString() }));
      return;
    }

    const deadline = now + 180n;
    const tx = await manager.collectDailyFees(deadline);
    const receipt = await tx.wait();
    if (!receipt || receipt.status !== 1) throw new Error("Daily LP fee settlement transaction did not succeed.");
    const parsed = receipt.logs.map(log => {
      try { return manager.interface.parseLog(log); } catch { return null; }
    }).find(event => event && event.name === "DailyLiquidityFeesSettled");
    if (!parsed) throw new Error("Transaction succeeded but DailyLiquidityFeesSettled event was not found.");
    console.log(JSON.stringify({
      status: "settled",
      transactionHash: receipt.hash,
      creatorTreasury,
      wldFeesCollected: parsed.args.wldFeesCollected.toString(),
      seasonTokenFeesCollected: parsed.args.seasonTokenFeesCollected.toString(),
      wldFromSwap: parsed.args.wldFromSwap.toString(),
      wldTransferred: parsed.args.wldTransferred.toString()
    }));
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

module.exports = { FEE_INTERVAL_SECONDS, isCollectionDue };
