"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { ethers } = require("hardhat");
const { buildSeasonSnapshot } = require("./ranking-indexer");

const ZERO = ethers.ZeroAddress;
const WAD = 10n ** 18n;
const MAX_SALE_LANDS = 16_500;
const MAX_BATCH = 100;
const GAS_ORACLE = "0x420000000000000000000000000000000000000F";

function integerEnv(name, fallback, min, max) {
  const raw = process.env[name];
  const value = raw === undefined || raw === "" ? fallback : Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(name + " must be an integer between " + min + " and " + max + ".");
  }
  return value;
}

async function withRpcRetry(operation, label) {
  const maxAttempts = 7;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (error) {
      const message = String(error && (error.shortMessage || error.message || error));
      const retryable = /429|too many requests|rate.?limit|503|502|timed? out|socket hang up|ECONNRESET/i.test(message);
      if (!retryable || attempt === maxAttempts) {
        throw new Error(label + " failed after " + attempt + " attempt(s): " + message);
      }
      const delayMs = Math.min(10_000, 300 * (2 ** (attempt - 1)));
      console.warn(label + " was rate-limited or temporarily unavailable; retrying in " + delayMs + "ms (" + attempt + "/" + maxAttempts + ").");
      await new Promise(resolve => setTimeout(resolve, delayMs));
    }
  }
  throw new Error(label + " exhausted retry attempts.");
}

function percentile(values, fraction) {
  if (!values.length) return 0n;
  const sorted = [...values].sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)];
}

async function deploy(name, args, measure) {
  const factory = await ethers.getContractFactory(name);
  const contract = await factory.deploy(...(args || []));
  const tx = contract.deploymentTransaction();
  if (!tx) throw new Error("Missing deployment transaction for " + name);
  await measure("infrastructure.deployments", async () => tx);
  await contract.waitForDeployment();
  return contract;
}

async function main() {
  const playersCount = integerEnv("PLAYERS", 10, 1, MAX_SALE_LANDS);
  const plotsPerPlayer = integerEnv("PLOTS_PER_PLAYER", 1, 1, MAX_BATCH);
  const avatarsPerPlayer = integerEnv("AVATARS_PER_PLAYER", 1, 1, MAX_BATCH);
  const claimFrequency = integerEnv("CLAIM_FREQUENCY", 4, 0, 24);
  const upgradeCount = integerEnv("UPGRADE_COUNT", 0, 0, 9);
  const attackFrequency = integerEnv("ATTACK_FREQUENCY", 1, 0, 8);
  const defenseFrequency = integerEnv("DEFENSE_FREQUENCY", 1, 0, 4);
  const prizeClaimsRequested = integerEnv("PRIZE_CLAIMS", 10, 0, 100);
  const seasonDays = integerEnv("SEASON_DAYS", 3, 3, 90);
  const totalPlots = playersCount * plotsPerPlayer;
  if (totalPlots > MAX_SALE_LANDS) {
    throw new Error("PLAYERS * PLOTS_PER_PLAYER cannot exceed the 16,500 sale parcels.");
  }
  if (claimFrequency > Math.floor((seasonDays * 24 * 2 / 3) / 3) - 1) {
    throw new Error("CLAIM_FREQUENCY exceeds the three-hour cooldown capacity of this season.");
  }
  if (attackFrequency > Math.floor((seasonDays * 24 * 2 / 3) / 6)) {
    throw new Error("ATTACK_FREQUENCY exceeds the six-hour combat rounds available in phases 2 and 3.");
  }
  if (defenseFrequency > Math.floor((seasonDays * 24 * 2 / 3) / 12) * 2) {
    throw new Error("DEFENSE_FREQUENCY exceeds the two-shields-per-local-day limit.");
  }

  const reportPath = path.resolve(process.env.SEASON_BENCHMARK_REPORT_PATH || "season-benchmark-report.json");
  const metrics = new Map();
  const startedAt = Date.now();
  let estimatedGasPriceWei = 0n;
  let nextBaseFeeWei = 0n;
  let medianPriorityFeeWei = 0n;
  let feeOracle = null;
  let liveProvider = null;
  let isWorldChainFork = false;
  const network = await ethers.provider.getNetwork();
  const chainId = Number(network.chainId);

  if (chainId === 480 && (await ethers.provider.getNetwork()).chainId === 480n) {
    isWorldChainFork = process.env.HARDHAT_FORK_WORLDCHAIN_MAINNET === "true";
  }
  if (isWorldChainFork) {
    const rpc = process.env.WORLDCHAIN_MAINNET_FORK_URL ||
      process.env.WORLDCHAIN_RPC_URL ||
      "https://worldchain-mainnet.g.alchemy.com/public";
    liveProvider = new ethers.JsonRpcProvider(rpc, 480);
    const history = await liveProvider.send("eth_feeHistory", ["0xA", "latest", [50]]);
    nextBaseFeeWei = BigInt(history.baseFeePerGas[history.baseFeePerGas.length - 1]);
    medianPriorityFeeWei = BigInt(history.reward[history.reward.length - 1][0]);
    estimatedGasPriceWei = nextBaseFeeWei + medianPriorityFeeWei;
    feeOracle = new ethers.Contract(GAS_ORACLE, [
      "function getL1Fee(bytes) view returns(uint256)",
      "function getOperatorFee(uint256) view returns(uint256)"
    ], ethers.provider);

    // Fork transactions execute locally. Supplying a conservative gas limit avoids
    // issuing an upstream eth_estimateGas request for every synthetic player action,
    // which can exhaust public RPC rate limits during large-plot benchmarks.
    const latestForkBlock = await ethers.provider.getBlock("latest");
    if (!latestForkBlock || latestForkBlock.gasLimit < 2_000_000n) {
      throw new Error("Unable to determine a safe local fork transaction gas limit.");
    }
    // Hardhat's EDR transaction gas cap is 16,777,216 even when the
    // forked L2 block gas limit is much larger. Keep the synthetic tx limit
    // below that local execution cap while preserving receipt-based gas usage.
    const forkBenchmarkGasLimit = [
      latestForkBlock.gasLimit / 2n,
      16_000_000n
    ].reduce((a, b) => a < b ? a : b);
    ethers.provider.estimateGas = async () => forkBenchmarkGasLimit;
  }

  async function measure(category, send) {
    const tx = await send();
    const receipt = await tx.wait();
    if (!receipt || receipt.status !== 1) throw new Error("Transaction failed in category " + category);
    let row = metrics.get(category);
    if (!row) {
      row = { count: 0, gas: [], executionFeeWei: 0n, l1FeeWei: 0n, operatorFeeWei: 0n };
      metrics.set(category, row);
    }
    row.count++;
    row.gas.push(BigInt(receipt.gasUsed));
    if (isWorldChainFork) {
      const transaction = await ethers.provider.getTransaction(receipt.hash);
      const unsigned = ethers.Transaction.from({
        type: transaction.type,
        chainId: transaction.chainId,
        nonce: transaction.nonce,
        gasLimit: transaction.gasLimit,
        to: transaction.to,
        value: transaction.value,
        data: transaction.data,
        accessList: transaction.accessList,
        gasPrice: transaction.gasPrice,
        maxFeePerGas: transaction.maxFeePerGas,
        maxPriorityFeePerGas: transaction.maxPriorityFeePerGas
      });
      // Query the forked fee oracle sequentially and retry transient upstream
      // throttling. Parallel oracle calls can trip public RPC 429 limits during
      // the 1,000-plot workload even though all game transactions execute locally.
      const l1 = await withRpcRetry(
        () => feeOracle.getL1Fee(unsigned.unsignedSerialized),
        "World Chain L1 fee oracle"
      );
      await new Promise(resolve => setTimeout(resolve, 100));
      const operator = await withRpcRetry(
        () => feeOracle.getOperatorFee(receipt.gasUsed),
        "World Chain operator fee oracle"
      );
      row.executionFeeWei += BigInt(receipt.gasUsed) * estimatedGasPriceWei;
      row.l1FeeWei += BigInt(l1);
      row.operatorFeeWei += BigInt(operator);
    } else {
      row.executionFeeWei += BigInt(receipt.gasUsed) * BigInt(receipt.gasPrice || 0n);
    }
    return receipt;
  }

  function totals() {
    const output = {};
    let txCount = 0;
    let gasTotal = 0n;
    let feeTotal = 0n;
    let l1Total = 0n;
    let operatorTotal = 0n;
    for (const [name, row] of metrics) {
      const sum = row.gas.reduce((a, b) => a + b, 0n);
      const fee = row.executionFeeWei + row.l1FeeWei + row.operatorFeeWei;
      txCount += row.count;
      gasTotal += sum;
      feeTotal += fee;
      l1Total += row.l1FeeWei;
      operatorTotal += row.operatorFeeWei;
      output[name] = {
        transactions: row.count,
        gasTotal: sum.toString(),
        gasMean: row.count ? (sum / BigInt(row.count)).toString() : "0",
        gasMedian: percentile(row.gas, 0.5).toString(),
        gasP95: percentile(row.gas, 0.95).toString(),
        gasMax: (row.gas.length ? row.gas.reduce((a, b) => a > b ? a : b) : 0n).toString(),
        executionFeeWei: row.executionFeeWei.toString(),
        l1FeeWei: row.l1FeeWei.toString(),
        operatorFeeWei: row.operatorFeeWei.toString(),
        estimatedFeeWei: fee.toString(),
        estimatedFeeEth: ethers.formatEther(fee)
      };
    }
    function groupFor(predicate) {
      let transactions = 0;
      let gasUsed = 0n;
      let executionFeeWei = 0n;
      let l1FeeWei = 0n;
      let operatorFeeWei = 0n;
      for (const [name, row] of metrics) {
        if (!predicate(name)) continue;
        transactions += row.count;
        gasUsed += row.gas.reduce((a, b) => a + b, 0n);
        executionFeeWei += row.executionFeeWei;
        l1FeeWei += row.l1FeeWei;
        operatorFeeWei += row.operatorFeeWei;
      }
      const feeWei = executionFeeWei + l1FeeWei + operatorFeeWei;
      return {
        transactions,
        gasUsed: gasUsed.toString(),
        executionFeeWei: executionFeeWei.toString(),
        l1FeeWei: l1FeeWei.toString(),
        operatorFeeWei: operatorFeeWei.toString(),
        estimatedFeeWei: feeWei.toString(),
        estimatedFeeEth: ethers.formatEther(feeWei)
      };
    }
    return {
      categories: output,
      groups: {
        playerOperations: groupFor(name => name.startsWith("players.")),
        keeperAndAdmin: groupFor(name => name.startsWith("keepers.")),
        infrastructure: groupFor(name => name.startsWith("infrastructure.")),
        benchmarkScaffolding: groupFor(name => name.startsWith("benchmark."))
      },
      totals: {
        transactions: txCount,
        gasUsed: gasTotal.toString(),
        executionFeeWei: [...metrics.values()].reduce((s, r) => s + r.executionFeeWei, 0n).toString(),
        l1FeeWei: l1Total.toString(),
        operatorFeeWei: operatorTotal.toString(),
        estimatedFeeWei: feeTotal.toString(),
        estimatedFeeEth: ethers.formatEther(feeTotal)
      }
    };
  }

  const deploymentBlock = await ethers.provider.getBlockNumber();
  const [deployer, developmentTreasury, creatorTreasury] = await ethers.getSigners();
  const mockWld = await deploy("MockWLD", [], measure);
  const manager = await deploy("SeasonManager", [deployer.address], measure);
  const now = Number((await ethers.provider.getBlock("latest")).timestamp);
  const startTime = now + 5 * 24 * 60 * 60; // Leave two days to configure before the default 72-hour presale.
  await measure("infrastructure.configuration", async () =>
    manager["createSeason(string,string,uint64,uint64)"](
      "WORLD COLONIES scalable benchmark", "WC-BENCH", startTime, seasonDays
    )
  );
  const seasonId = await manager.seasonCount();
  const season = await manager.seasons(seasonId);
  const token = await ethers.getContractAt("SeasonToken", season.token);

  const vault = await deploy("MerklePrizeVault", [
    deployer.address, await mockWld.getAddress(), await manager.getAddress()
  ], measure);
  const registry = await deploy("PlayerRegistry", [deployer.address], measure);
  const land = await deploy("SeasonalLandNFT", [deployer.address], measure);
  await measure("infrastructure.configuration", async () => land.configureSeasonIdentity(seasonId));
  await measure("infrastructure.configuration", async () => land.setPlayerRegistry(await registry.getAddress()));

  const landSale = await deploy("SeasonalLandSale", [
    deployer.address, await mockWld.getAddress(), await land.getAddress(),
    await manager.getAddress(), await vault.getAddress(),
    developmentTreasury.address, creatorTreasury.address, WAD
  ], measure);
  await measure("infrastructure.configuration", async () => vault.setSaleAuthorization(await landSale.getAddress(), true));
  await measure("infrastructure.configuration", async () => land.setSale(await landSale.getAddress()));
  await measure("infrastructure.configuration", async () => manager.setSeasonLandNFT(seasonId, await land.getAddress()));

  const avatarNFT = await deploy("CombatAvatarNFT", [deployer.address], measure);
  await measure("infrastructure.configuration", async () => avatarNFT.configureSeasonIdentity(seasonId));
  await measure("infrastructure.configuration", async () => avatarNFT.setPlayerRegistry(await registry.getAddress()));
  await measure("infrastructure.configuration", async () => manager.setSeasonAvatarNFT(seasonId, await avatarNFT.getAddress()));
  const avatarSale = await deploy("CombatAvatarSale", [
    deployer.address, await mockWld.getAddress(), await avatarNFT.getAddress(),
    await manager.getAddress(), await vault.getAddress(),
    developmentTreasury.address, creatorTreasury.address, ethers.parseEther("2.5")
  ], measure);
  await measure("infrastructure.configuration", async () => vault.setSaleAuthorization(await avatarSale.getAddress(), true));
  await measure("infrastructure.configuration", async () => avatarNFT.setSale(await avatarSale.getAddress()));

  const consumables = await deploy("CombatConsumables", [
    deployer.address, await mockWld.getAddress(), await land.getAddress(),
    await manager.getAddress(), await vault.getAddress(),
    developmentTreasury.address, creatorTreasury.address, seasonId,
    ethers.parseEther("0.05"), ethers.parseEther("0.05"), 7250, 1250, 1000, 500
  ], measure);

  const production = await deploy("ProductionEngine", [
    await land.getAddress(), await manager.getAddress(), seasonId, WAD
  ], measure);
  await measure("infrastructure.configuration", async () =>
    manager.setSeasonModule(seasonId, await production.getAddress(), true, false)
  );
  await measure("infrastructure.configuration", async () =>
    manager.setSeasonClosureModules(seasonId, await production.getAddress(), await vault.getAddress())
  );
  const eventEngine = await deploy("SeasonEventEngine", [
    deployer.address, await manager.getAddress()
  ], measure);
  await measure("infrastructure.configuration", async () =>
    manager.setSeasonEventEngine(seasonId, await eventEngine.getAddress())
  );
  const progression = await deploy("LandProgression", [
    await land.getAddress(), await manager.getAddress(), season.token,
    seasonId, deployer.address, ZERO
  ], measure);
  await measure("infrastructure.configuration", async () => production.setLandProgression(await progression.getAddress()));
  await measure("infrastructure.configuration", async () => progression.setProductionEngine(await production.getAddress()));
  await measure("infrastructure.configuration", async () =>
    manager.setSeasonModule(seasonId, await progression.getAddress(), false, true)
  );
  const combat = await deploy("CombatEngine", [
    await land.getAddress(), await avatarNFT.getAddress(), await manager.getAddress(),
    await production.getAddress(), season.token, await progression.getAddress(), seasonId
  ], measure);
  await measure("infrastructure.configuration", async () =>
    manager.setSeasonModule(seasonId, await combat.getAddress(), false, true)
  );
  await measure("infrastructure.configuration", async () => vault.setSaleAuthorization(await consumables.getAddress(), true));
  await measure("infrastructure.configuration", async () => consumables.setCombatEngine(await combat.getAddress()));
  await measure("infrastructure.configuration", async () => combat.setConsumables(await consumables.getAddress()));

  await measure("infrastructure.configuration", async () =>
    manager.setSeasonPrices(seasonId, WAD, ethers.parseEther("2.5"), ethers.parseEther("0.05"), ethers.parseEther("0.05"))
  );
  const presaleStart = startTime - 3 * 24 * 60 * 60;
  await ethers.provider.send("evm_setNextBlockTimestamp", [presaleStart]);
  await ethers.provider.send("evm_mine", []);
  await measure("infrastructure.configuration", async () => manager.openLandSales(seasonId));
  await measure("infrastructure.configuration", async () => landSale.startSale());

  const players = [];
  const totalWldPerPlayer = BigInt(plotsPerPlayer) * WAD +
    BigInt(avatarsPerPlayer) * ethers.parseEther("2.5") +
    BigInt(defenseFrequency + attackFrequency) * ethers.parseEther("0.05");
  const fundingPerPlayer = totalWldPerPlayer + ethers.parseEther("1");
  for (let i = 0; i < playersCount; i++) {
    const privateKey = ethers.keccak256(ethers.toUtf8Bytes("WORLD-COLONIES-BENCHMARK-" + (process.env.BENCHMARK_SEED || "2026") + "-" + i));
    const wallet = new ethers.Wallet(privateKey, ethers.provider);
    players.push({ wallet, landIds: [], claimed: 0, upgrades: 0, attacks: 0, shields: 0, avatars: 0 });
    await ethers.provider.send("hardhat_setBalance", [wallet.address, ethers.toBeHex(ethers.parseEther("5"))]);
    await measure("benchmark.funding", async () => mockWld.mint(wallet.address, fundingPerPlayer));
  }

  for (const player of players) {
    await measure("players.registration", async () => registry.connect(player.wallet).register());
    await measure("players.landApproval", async () =>
      mockWld.connect(player.wallet).approve(await landSale.getAddress(), ethers.MaxUint256)
    );
    const before = Number(await land.totalMinted());
    await measure("players.landPurchases", async () =>
      landSale.connect(player.wallet).buyAvailableLands(plotsPerPlayer)
    );
    const after = Number(await land.totalMinted());
    if (after - before !== plotsPerPlayer) throw new Error("Parcel purchase count mismatch.");
    player.landIds = Array.from({ length: plotsPerPlayer }, (_, j) => before + j + 1);
  }

  const start = Number(season.startTime);
  const end = Number(season.endTime);
  const durationSeconds = end - start;
  const phaseTwoStart = start + Math.floor(durationSeconds / 3);
  const phaseThreeStart = start + Math.floor(durationSeconds * 2 / 3);
  const claimTimes = [];
  for (let i = 1; i <= claimFrequency; i++) {
    claimTimes.push(start + Math.floor((durationSeconds * 2 / 3) * i / (claimFrequency + 1)));
  }

  async function moveTo(timestamp) {
    const latest = Number((await ethers.provider.getBlock("latest")).timestamp);
    if (timestamp < latest) return false;
    if (timestamp > latest) {
      await ethers.provider.send("evm_setNextBlockTimestamp", [timestamp]);
      await ethers.provider.send("evm_mine", []);
    }
    return true;
  }

  for (let wave = 0; wave < claimTimes.length; wave++) {
    await moveTo(claimTimes[wave]);
    for (const player of players) {
      const currentTimestamp = Number((await ethers.provider.getBlock("latest")).timestamp);
      if (currentTimestamp >= phaseThreeStart) break;
      await measure("players.productionClaims", async () =>
        production.connect(player.wallet).claimAllEligible()
      );
      player.claimed++;
      if (player.upgrades < upgradeCount) {
        const landId = player.landIds[0];
        const level = Number(await progression.levelOf(landId));
        const availableAt = Number(await progression.nextUpgradeAt(landId));
        const cost = (10n << BigInt(level - 1)) * WAD;
        const balance = await token.balanceOf(player.wallet.address);
        const latest = Number((await ethers.provider.getBlock("latest")).timestamp);
        if (latest >= availableAt && balance >= cost) {
          await measure("players.landUpgrades", async () =>
            progression.connect(player.wallet).upgradeLand(landId, 0)
          );
          player.upgrades++;
        }
      }
    }
  }

  if (Number((await ethers.provider.getBlock("latest")).timestamp) >= end) {
    throw new Error("The selected workload exhausted the season before avatar sales could be exercised; reduce PLAYERS or activity frequencies.");
  }
  await moveTo(phaseTwoStart + 1);
  for (const player of players) {
    await measure("players.avatarApprovals", async () =>
      mockWld.connect(player.wallet).approve(await avatarSale.getAddress(), ethers.MaxUint256)
    );
    await measure("players.avatarPurchases", async () =>
      avatarSale.connect(player.wallet).buyAvatars(avatarsPerPlayer)
    );
    player.avatars = avatarsPerPlayer;
  }

  if (defenseFrequency > 0 || attackFrequency > 0) {
    await moveTo(phaseTwoStart + 2 * 60 * 60);
    for (const player of players) {
      await measure("players.consumableApprovals", async () =>
        mockWld.connect(player.wallet).approve(await consumables.getAddress(), ethers.MaxUint256)
      );
      if (defenseFrequency > 0) {
        await measure("players.shieldPurchases", async () =>
          consumables.connect(player.wallet).buyShields(defenseFrequency)
        );
      }
      if (attackFrequency > 0) {
        await measure("players.attackBoostPurchases", async () =>
          consumables.connect(player.wallet).buyAttackBoosts(attackFrequency)
        );
      }
    }
  }

  const latestBeforeShields = Number((await ethers.provider.getBlock("latest")).timestamp);
  const firstShieldActivation = Math.max(phaseTwoStart + 2 * 60 * 60, latestBeforeShields + 1);
  for (let i = 0; i < defenseFrequency; i++) {
    const activationTime = firstShieldActivation + i * 12 * 60 * 60;
    if (activationTime >= end) break;
    if (!(await moveTo(activationTime))) continue;
    for (const player of players) {
      const landId = player.landIds[player.landIds.length - 1];
      const active = await consumables.isShieldActive(landId);
      if (!active) {
        try {
          await measure("players.shieldActivations", async () =>
            consumables.connect(player.wallet).activateShield(landId)
          );
          player.shields++;
        } catch (error) {
          if (!String(error.message).includes("DailyShieldLimitReached")) throw error;
        }
      }
    }
  }

  const firstAttackRound = phaseTwoStart + 3 * 60 * 60;
  const attackRoundsAvailable = Math.max(0, Math.floor((end - 1 - firstAttackRound) / (6 * 60 * 60)) + 1);
  const selectedAttackRounds = Math.min(attackFrequency, attackRoundsAvailable);
  const attackRoundOffset = attackRoundsAvailable - selectedAttackRounds;
  for (let i = 0; i < selectedAttackRounds; i++) {
    const attackTime = firstAttackRound + (attackRoundOffset + i) * 6 * 60 * 60;
    if (attackTime >= end) break;
    if (!(await moveTo(attackTime))) continue;
    for (let index = 0; index < players.length; index++) {
      const player = players[index];
      if (players.length < 2) continue;
      const target = players[(index + 1) % players.length];
      const targetLandId = target.landIds[0];
      if (await consumables.isShieldActive(targetLandId)) continue;
      const balance = await token.balanceOf(player.wallet.address);
      const avatars = await avatarNFT.avatarCountOf(player.wallet.address);
      if (avatars === 0n || balance / avatars < ethers.parseEther("12.5")) continue;
      const hasBoost = (await consumables.attackBoostBalanceOf(player.wallet.address)) > 0n;
      await measure("players.combatAttacks", async () =>
        hasBoost
          ? combat.connect(player.wallet).attackWithBoost(targetLandId)
          : combat.connect(player.wallet).attack(targetLandId)
      );
      player.attacks++;
    }
  }

  await moveTo(end + 1);
  const finalizationBatchSize = Number(await production.MAX_LAND_IDS_PER_FINALIZATION());
  let finalizationBatches = 0;
  while (!(await production.productionFinalized())) {
    await measure("keepers.productionFinalization", async () => production.finalizeSeason(finalizationBatchSize));
    finalizationBatches++;
  }

  const snapshot = await buildSeasonSnapshot({
    provider: ethers.provider,
    seasonManagerAddress: await manager.getAddress(),
    seasonId,
    fromBlock: deploymentBlock
  });
  await measure("keepers.merkleRootPublication", async () =>
    vault.publishMerkleRoot(
      seasonId, snapshot.root, snapshot.snapshotBlock,
      snapshot.winnerCount, BigInt(snapshot.totalAllocated)
    )
  );
  for (const checkId of [0, 1, 2]) {
    await measure("keepers.prizeAuditChecks", async () => vault.setAuditCheck(seasonId, checkId, true));
  }
  await measure("keepers.prizeFinalization", async () => vault.finalizeSeason(seasonId));

  let prizeClaims = 0;
  let prizeClaimsSkippedInsufficientCly = 0;
  for (const entry of snapshot.entries.slice(0, prizeClaimsRequested)) {
    const player = players.find(p => p.wallet.address.toLowerCase() === entry.account.toLowerCase());
    if (!player) continue;
    const balance = await token.balanceOf(player.wallet.address);
    if (balance < BigInt(entry.score)) {
      prizeClaimsSkippedInsufficientCly++;
      continue;
    }
    await measure("players.prizeClaims", async () =>
      vault.connect(player.wallet).claimPrize(
        seasonId, BigInt(entry.score), entry.rank, BigInt(entry.amount), entry.proof
      )
    );
    prizeClaims++;
  }

  const measured = totals();
  const operationalGas = BigInt(measured.totals.gasUsed) - BigInt(measured.groups.benchmarkScaffolding.gasUsed);
  const operationalFeeWei = BigInt(measured.totals.estimatedFeeWei) - BigInt(measured.groups.benchmarkScaffolding.estimatedFeeWei);
  measured.perPlayer = {
    gasUsed: (operationalGas / BigInt(playersCount)).toString(),
    estimatedFeeWei: (operationalFeeWei / BigInt(playersCount)).toString(),
    estimatedFeeEth: ethers.formatEther(operationalFeeWei / BigInt(playersCount))
  };
  measured.perPlot = {
    gasUsed: (operationalGas / BigInt(totalPlots)).toString(),
    estimatedFeeWei: (operationalFeeWei / BigInt(totalPlots)).toString(),
    estimatedFeeEth: ethers.formatEther(operationalFeeWei / BigInt(totalPlots))
  };
  const report = {
    schema: "world-colonies.scalable-season-benchmark.v1",
    createdAt: new Date().toISOString(),
    network: {
      name: (await ethers.provider.getNetwork()).name,
      chainId: chainId,
      worldChainMainnetFork: isWorldChainFork,
      feePricing: isWorldChainFork
        ? "Live World Chain Mainnet eth_feeHistory plus fork GasPriceOracle L1/operator fees"
        : "Local Hardhat receipt gas price; not a World Chain fee quote",
      feeSnapshot: isWorldChainFork ? {
        nextBaseFeeWei: nextBaseFeeWei.toString(),
        medianPriorityFeeWei: medianPriorityFeeWei.toString(),
        estimatedExecutionGasPriceWei: estimatedGasPriceWei.toString(),
        gasPriceOracle: GAS_ORACLE
      } : null,
      transactionGasLimitPolicy: isWorldChainFork
        ? "Fork-only: transaction gas limit is set to 50% of the local fork block gas limit; receipts record actual gas used. Upstream eth_estimateGas is bypassed to reduce RPC rate-limit pressure."
        : "Local Hardhat default"
    },
    parameters: {
      players: playersCount,
      plotsPerPlayer,
      totalPlots,
      avatarsPerPlayer,
      claimFrequency,
      upgradeCountPerPlayerFirstPlot: upgradeCount,
      attackFrequency,
      defenseFrequency,
      prizeClaimsRequested,
      seasonDays,
      batchPurchaseLimit: MAX_BATCH
    },
    outcomes: {
      registeredPlayers: players.length,
      parcelsPurchased: players.reduce((sum, player) => sum + player.landIds.length, 0),
      avatarsMinted: players.reduce((sum, player) => sum + player.avatars, 0),
      productionClaimTransactions: players.reduce((sum, player) => sum + player.claimed, 0),
      upgradesExecuted: players.reduce((sum, player) => sum + player.upgrades, 0),
      attacksExecuted: players.reduce((sum, player) => sum + player.attacks, 0),
      shieldsActivated: players.reduce((sum, player) => sum + player.shields, 0),
      productionFinalizationBatchSize: finalizationBatchSize,
      productionFinalizationBatches: finalizationBatches,
      rankingCandidates: players.length,
      rankingWinners: snapshot.entries.length,
      prizeClaimsExecuted: prizeClaims,
      prizeClaimsSkippedInsufficientCly,
      prizePoolWld: ethers.formatEther(await vault.prizePool(seasonId)),
      totalWldPaidByPlayers: ethers.formatEther(
        BigInt(playersCount) * (
          BigInt(plotsPerPlayer) * WAD +
          BigInt(avatarsPerPlayer) * ethers.parseEther("2.5") +
          BigInt(defenseFrequency + attackFrequency) * ethers.parseEther("0.05")
        )
      )
    },
    gas: measured,
    exclusions: [
      "Benchmark-only MockWLD funding and deterministic player wallets are scaffolding, not production user transactions. WLD transfer/approval gas may differ from the live WLD token implementation.",
      "The 5% WLD liquidity reserve is accumulated by the sale contracts, but production CLY/WLD Uniswap v4 seeding and liquidity-management operations are not included in this gameplay workload.",
      "Off-chain indexer computation is timed only indirectly by the full script duration; only root publication and prize finalization are on-chain gas.",
      "Creating and wiring the following season is not included in this first-season workload; the report covers one full season from initial deployment through prize claims.",
      "Prize claims are attempted only when the wallet still holds CLY equal to its exact ranking score. Spent upgrade CLY is not replenished by this benchmark."
    ],
    elapsedMs: Date.now() - startedAt,
    contracts: {
      seasonManager: await manager.getAddress(),
      seasonToken: season.token,
      landNFT: await land.getAddress(),
      landSale: await landSale.getAddress(),
      avatarNFT: await avatarNFT.getAddress(),
      avatarSale: await avatarSale.getAddress(),
      productionEngine: await production.getAddress(),
      landProgression: await progression.getAddress(),
      combatEngine: await combat.getAddress(),
      consumables: await consumables.getAddress(),
      prizeVault: await vault.getAddress()
    }
  };

  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n", { mode: 0o600 });
  if (liveProvider) await liveProvider.destroy();
  process.stdout.write(JSON.stringify({
    reportPath,
    players: playersCount,
    plots: totalPlots,
    transactions: measured.totals.transactions,
    gasUsed: measured.totals.gasUsed,
    estimatedFeeEth: measured.totals.estimatedFeeEth,
    prizeClaims,
    elapsedMs: report.elapsedMs
  }, null, 2) + "\n");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
