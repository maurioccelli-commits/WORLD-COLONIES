const { ethers } = require("hardhat");

async function deploy(name, args = []) {
  const Factory = await ethers.getContractFactory(name);
  const instance = await Factory.deploy(...args);
  await instance.waitForDeployment();
  return instance;
}

async function main() {
  const participantCount = Number(process.env.RANKING_BENCHMARK_PARTICIPANTS || 18050);
  const batchSize = Number(process.env.RANKING_BENCHMARK_BATCH_SIZE || 10);
  if (!Number.isInteger(participantCount) || participantCount <= 18000) {
    throw new Error("RANKING_BENCHMARK_PARTICIPANTS must be greater than 18000.");
  }
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 20) {
    throw new Error("RANKING_BENCHMARK_BATCH_SIZE must be between 1 and 20.");
  }

  const now = BigInt((await ethers.provider.getBlock("latest")).timestamp);
  const batcher = await deploy("RankingUpdateBatcher");
  const manager = await deploy("MockRankingSeasonManager", [
    await batcher.getAddress(),
    now + 1n,
    now + 86400n
  ]);
  const ranking = await deploy("RankingEngine", [await manager.getAddress(), 1, 100]);

  let submitted = 0;
  let totalGas = 0n;
  const started = Date.now();

  // Descending addresses and ascending scores exercise heap sift-up on every insertion.
  for (let offset = 0; offset < participantCount; offset += batchSize) {
    const count = Math.min(batchSize, participantCount - offset);
    const accounts = [];
    const scores = [];
    for (let j = 0; j < count; j++) {
      const i = BigInt(offset + j + 1);
      accounts.push(ethers.getAddress(ethers.toBeHex((1n << 160n) - i, 20)));
      scores.push(i);
    }
    const tx = await batcher.updateMany(await ranking.getAddress(), accounts, scores);
    const receipt = await tx.wait();
    totalGas += receipt.gasUsed;
    submitted += count;
    if (submitted % 1000 === 0 || submitted === participantCount) {
      process.stdout.write("Inserted " + submitted + "/" + participantCount + " participants\n");
    }
  }

  if (Number(await ranking.heapLength()) !== participantCount) {
    throw new Error("Heap length mismatch after stress insertions.");
  }

  await ethers.provider.send("evm_setNextBlockTimestamp", [Number(now + 86400n)]);
  await ethers.provider.send("evm_mine", []);
  await (await batcher.markProductionFinalized()).wait();
  const finalizeTx = await ranking.finalize();
  const finalizeReceipt = await finalizeTx.wait();
  const winners = Number(await ranking.winnerCount());
  if (winners !== 100) throw new Error("Expected 100 ranked winners, got " + winners);

  console.log(JSON.stringify({
    participants: participantCount,
    batchSize,
    updateTransactions: Math.ceil(participantCount / batchSize),
    updateGasTotal: totalGas.toString(),
    finalizeGas: finalizeReceipt.gasUsed.toString(),
    winnerCount: winners,
    elapsedMs: Date.now() - started,
    note: "Local Hardhat stress benchmark; not a World Chain RPC or production gas guarantee."
  }, null, 2));
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
