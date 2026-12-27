"use strict";

const fs = require("node:fs");
const path = require("node:path");

const diagnosticRetryHelper = `async function getLogsWithRetry(provider, filter) {
  const maxAttempts = 6;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const logs = await provider.getLogs(filter);
      await new Promise(resolve => setTimeout(resolve, 500));
      return logs;
    } catch (error) {
      const rpcCode = error.error && error.error.code;
      const message = String(error.shortMessage || error.message || error);
      const retryable = rpcCode === 429 || /429|rate limit|compute units per second|timeout/i.test(message);
      if (!retryable || attempt === maxAttempts - 1) throw error;
      const delayMs = Math.min(16000, 500 * (2 ** attempt));
      console.warn("MockWLD history scan RPC throttled; retrying after " + delayMs + "ms.");
      await new Promise(resolve => setTimeout(resolve, delayMs));
    }
  }
  throw new Error("Unreachable MockWLD log retry state.");
}`;


const target = path.resolve("source/contracts/scripts/deploy.js");
const source = fs.readFileSync(target, "utf8");

const originalDeployFunction = `async function deployContract(name, args = []) {
  const Factory = await ethers.getContractFactory(name);
  const contract = await Factory.deploy(...args);
  await contract.waitForDeployment();
  return contract;
}`;

const diagnosticDeployFunction = `function hasInvalidSeasonSelector(error) {
  const pending = [error];
  const seen = new Set();
  while (pending.length) {
    const current = pending.pop();
    if (current === null || current === undefined) continue;
    if (typeof current === "string") {
      if (/0xd40820c3/i.test(current)) return true;
      continue;
    }
    if (typeof current !== "object" || seen.has(current)) continue;
    seen.add(current);
    for (const key of ["data", "error", "info", "cause", "value", "message", "shortMessage"]) {
      if (current[key] !== undefined) pending.push(current[key]);
    }
  }
  return false;
}

async function deployContract(name, args = []) {
  console.log("[DEPLOY_STAGE_BEGIN] " + name);
  const Factory = await ethers.getContractFactory(name);
  const [deploymentSigner] = await ethers.getSigners();
  try {
    let contract;
    if (name === "RankingEngine") {
      const managerAddress = args[0];
      const seasonId = args[1];
      const manager = await ethers.getContractAt("SeasonManager", managerAddress);
      const deployRequest = await Factory.getDeployTransaction(...args);
      let estimatedGas = null;
      let lastReadiness = null;

      for (let attempt = 0; attempt < 6; attempt++) {
        try {
          const [seasonCount, season] = await Promise.all([
            manager.seasonCount(),
            manager.seasons(seasonId)
          ]);
          const tokenAddress = season.token || season[0];
          const startTime = season.startTime !== undefined ? season.startTime : season[1];
          const endTime = season.endTime !== undefined ? season.endTime : season[2];
          const ready = BigInt(seasonCount) >= BigInt(seasonId) &&
            tokenAddress && tokenAddress.toLowerCase() !== ethers.ZeroAddress.toLowerCase() &&
            BigInt(endTime) > BigInt(startTime);
          lastReadiness = {
            seasonCount: seasonCount.toString(),
            seasonId: seasonId.toString(),
            token: tokenAddress || null,
            startTime: startTime === undefined ? null : startTime.toString(),
            endTime: endTime === undefined ? null : endTime.toString()
          };
          if (ready) {
            try {
              estimatedGas = await ethers.provider.estimateGas({
                ...deployRequest,
                from: deploymentSigner.address
              });
              console.log("[RANKING_ENGINE_ESTIMATE_CONFIRMED] " + JSON.stringify({
                attempt: attempt + 1,
                estimatedGas: estimatedGas.toString(),
                season: lastReadiness
              }));
              break;
            } catch (estimateError) {
              if (!hasInvalidSeasonSelector(estimateError)) throw estimateError;
              console.warn("[RANKING_ENGINE_STALE_STATE_RETRY] InvalidSeason during estimateGas; no deployment transaction was broadcast. " +
                JSON.stringify({ attempt: attempt + 1, season: lastReadiness }));
            }
          } else {
            console.warn("[RANKING_ENGINE_SEASON_NOT_VISIBLE] Waiting for confirmed season state before estimateGas. " +
              JSON.stringify({ attempt: attempt + 1, season: lastReadiness }));
          }
        } catch (readError) {
          if (!hasInvalidSeasonSelector(readError)) throw readError;
          console.warn("[RANKING_ENGINE_STATE_READ_RETRY] RPC returned InvalidSeason while checking readiness.");
        }

        if (attempt < 5) {
          await new Promise(resolve => setTimeout(resolve, Math.min(8000, 1000 * (2 ** attempt))));
        }
      }

      if (estimatedGas === null) {
        throw new Error("RankingEngine deployment stopped before broadcast: season state did not become consistently visible after bounded retries. Last state: " +
          JSON.stringify(lastReadiness));
      }

      // Re-check the season immediately before broadcasting. Supplying gasLimit prevents
      // ContractFactory.deploy from performing a second, potentially stale estimateGas.
      const finalSeason = await manager.seasons(seasonId);
      const finalToken = finalSeason.token || finalSeason[0];
      const finalStart = finalSeason.startTime !== undefined ? finalSeason.startTime : finalSeason[1];
      const finalEnd = finalSeason.endTime !== undefined ? finalSeason.endTime : finalSeason[2];
      if (!finalToken || finalToken.toLowerCase() === ethers.ZeroAddress.toLowerCase() ||
          BigInt(finalEnd) <= BigInt(finalStart)) {
        throw new Error("RankingEngine deployment stopped before broadcast: season readiness check changed.");
      }
      const gasLimit = estimatedGas * 125n / 100n;
      console.log("[RANKING_ENGINE_BROADCAST_GUARD] " + JSON.stringify({
        estimatedGas: estimatedGas.toString(),
        gasLimit: gasLimit.toString(),
        seasonId: seasonId.toString()
      }));
      contract = await Factory.deploy(...args, { gasLimit });
    } else {
      contract = await Factory.deploy(...args);
    }

    const deploymentTx = contract.deploymentTransaction();
    console.log("[DEPLOY_STAGE_BROADCAST] " + JSON.stringify({
      contract: name,
      transactionHash: deploymentTx ? deploymentTx.hash : null
    }));
    await contract.waitForDeployment();
    const receipt = deploymentTx ? await deploymentTx.wait() : null;
    console.log("[DEPLOY_STAGE_CONFIRMED] " + JSON.stringify({
      contract: name,
      address: await contract.getAddress(),
      transactionHash: deploymentTx ? deploymentTx.hash : null,
      blockNumber: receipt ? receipt.blockNumber : null,
      gasUsed: receipt ? receipt.gasUsed.toString() : null
    }));
    return contract;
  } catch (error) {
    const rpcError = error.info && error.info.error ? error.info.error : null;
    const detail = {
      contract: name,
      code: error.code || null,
      shortMessage: error.shortMessage || null,
      reason: error.reason || null,
      message: error.message || String(error),
      data: error.data || (rpcError && rpcError.data) || null,
      action: error.action || null,
      rpcCode: rpcError ? rpcError.code : null,
      rpcMessage: rpcError ? rpcError.message : null
    };
    console.error("[DEPLOY_STAGE_FAILURE] " + JSON.stringify(detail));
    throw new Error("Deployment stage " + name + " failed: " +
      (detail.shortMessage || detail.reason || detail.message), { cause: error });
  }
}`;

const original = `  if (wldAddress) {
    if (!ethers.isAddress(wldAddress)) throw new Error("WLD_TOKEN_ADDRESS is not a valid address.");
    wld = wldAddress;
  } else {
    const mock = await deployContract("MockWLD");
    await (await mock.mint(deployer.address, ethers.parseUnits("1000000", 18))).wait();
    wld = await mock.getAddress();
    mockWldAddress = wld;
  }`;

const recovery = `  const reuseExistingMockWld = process.env.REUSE_EXISTING_MOCK_WLD === "true";
  const expectedExistingMockWldAddress = process.env.EXPECTED_REUSED_MOCK_WLD_ADDRESS;
  if (reuseExistingMockWld) {
    if (!wldAddress || !expectedExistingMockWldAddress ||
        !ethers.isAddress(wldAddress) || !ethers.isAddress(expectedExistingMockWldAddress) ||
        wldAddress.toLowerCase() !== expectedExistingMockWldAddress.toLowerCase()) {
      throw new Error("Existing MockWLD recovery requires WLD_TOKEN_ADDRESS and an identical EXPECTED_REUSED_MOCK_WLD_ADDRESS.");
    }
    const code = await ethers.provider.getCode(wldAddress);
    if (code === "0x") throw new Error("The configured existing MockWLD address has no contract code.");
    const existingMock = new ethers.Contract(wldAddress, [
      "function name() view returns (string)",
      "function symbol() view returns (string)",
      "function decimals() view returns (uint8)",
      "function totalSupply() view returns (uint256)",
      "function balanceOf(address) view returns (uint256)",
      "event Transfer(address indexed from, address indexed to, uint256 value)"
    ], ethers.provider);
    const [name, symbol, decimals, totalSupply, deployerBalance] = await Promise.all([
      existingMock.name(), existingMock.symbol(), existingMock.decimals(),
      existingMock.totalSupply(), existingMock.balanceOf(deployer.address)
    ]);
    const expectedSupply = ethers.parseUnits("1000000", 18);
    if (name !== "Mock WLD" || symbol !== "mWLD" || Number(decimals) !== 18 ||
        totalSupply !== expectedSupply || deployerBalance !== expectedSupply) {
      throw new Error("Existing MockWLD does not match the expected name, symbol, decimals, supply and deployer balance. No new token will be created.");
    }
    // Full history through this block was already verified successfully in CI run 52023075177.
    // MockWLD is permissionless-mint on Sepolia, so only newly added mint events need scanning now.
    const verifiedHistoryThroughBlock = 38889652;
    const scanFromBlock = Number(process.env.MOCKWLD_SCAN_FROM_BLOCK || String(verifiedHistoryThroughBlock + 1));
    const latestBlock = await ethers.provider.getBlockNumber();
    const scanToBlock = Number(process.env.MOCKWLD_SCAN_TO_BLOCK || String(latestBlock));
    if (!Number.isSafeInteger(scanFromBlock) || !Number.isSafeInteger(scanToBlock) ||
        scanFromBlock !== verifiedHistoryThroughBlock + 1 ||
        scanToBlock < scanFromBlock || scanToBlock > latestBlock) {
      throw new Error("Invalid incremental MockWLD mint-history scan range or unrecognized verified checkpoint.");
    }
    const mintFilter = existingMock.filters.Transfer(ethers.ZeroAddress, null);
    let mintedTotal = 0n;
    let mintedToDeployer = 0n;
    let mintEventCount = 0;
    let deployerMintEventCount = 0;
    for (let fromBlock = scanFromBlock; fromBlock <= scanToBlock; fromBlock += 10) {
      const toBlock = Math.min(fromBlock + 9, scanToBlock);
      const logs = await getLogsWithRetry(ethers.provider, {
        address: wldAddress,
        fromBlock,
        toBlock,
        topics: mintFilter.topics
      });
      for (const log of logs) {
        const parsed = existingMock.interface.parseLog(log);
        if (!parsed) throw new Error("Could not decode an existing MockWLD mint event.");
        const recipient = parsed.args.to;
        const amount = parsed.args.value;
        mintedTotal += amount;
        mintEventCount++;
        if (recipient.toLowerCase() === deployer.address.toLowerCase()) {
          mintedToDeployer += amount;
          deployerMintEventCount++;
        }
      }
    }
    if (mintedTotal !== 0n || mintedToDeployer !== 0n ||
        mintEventCount !== 0 || deployerMintEventCount !== 0) {
      throw new Error("Unexpected MockWLD mint event found after the previously verified history checkpoint. Deployment stopped; investigate the new mint before proceeding.");
    }
    wld = wldAddress;
    mockWldAddress = wldAddress;
    console.log("Reusing verified existing MockWLD; no token deployment or mint will be repeated.");
  } else if (wldAddress) {
    if (!ethers.isAddress(wldAddress)) throw new Error("WLD_TOKEN_ADDRESS is not a valid address.");
    const code = await ethers.provider.getCode(wldAddress);
    if (code === "0x") throw new Error("WLD_TOKEN_ADDRESS has no contract code.");
    wld = wldAddress;
  } else {
    const mock = await deployContract("MockWLD");
    await (await mock.mint(deployer.address, ethers.parseUnits("1000000", 18))).wait();
    wld = await mock.getAddress();
    mockWldAddress = wld;
  }`;

const deployFunctionOccurrences = source.split(originalDeployFunction).length - 1;
const mockBlockOccurrences = source.split(original).length - 1;
if (deployFunctionOccurrences !== 1 || mockBlockOccurrences !== 1) {
  throw new Error(`Expected exactly one deployContract function and one original MockWLD block; found deployContract=${deployFunctionOccurrences}, MockWLD=${mockBlockOccurrences}. Refusing to alter deployment source.`);
}

const originalSeasonStart = '  const seasonStart = BigInt(latest.timestamp) + seasonDelay;';
const originalManagerBlock = `  const manager = await deployContract("SeasonManager", [deployer.address]);
  const seasonTx = await manager.createSeason("WORLD COLONIES Season 1", "WC-S1", seasonStart);
  await seasonTx.wait();
  // createSeason deploys the season-specific ERC-20 internally; keep its cost separate
  // from the reusable game contracts and their configuration transactions.
  const seasonTokenCreationTxHash = seasonTx.hash.toLowerCase();
  const seasonId = await manager.seasonCount();`;
const recoveredManagerBlock = `  let manager;
  let seasonId;
  let seasonTokenCreationTxHash;
  if (process.env.REUSE_EXISTING_SEASON_MANAGER === "true") {
    const expectedManager = process.env.EXPECTED_EXISTING_SEASON_MANAGER_ADDRESS;
    const expectedToken = process.env.EXPECTED_EXISTING_SEASON_TOKEN_ADDRESS;
    const expectedSeasonId = BigInt(process.env.EXPECTED_EXISTING_SEASON_ID || "1");
    const expectedStart = BigInt(process.env.EXPECTED_EXISTING_SEASON_START || "1798414570");
    const expectedEnd = BigInt(process.env.EXPECTED_EXISTING_SEASON_END || "1799710570");
    if (!expectedManager || !expectedToken || !ethers.isAddress(expectedManager) || !ethers.isAddress(expectedToken) ||
        expectedSeasonId !== 1n || expectedManager.toLowerCase() !== "0x7d0d5bde2a073b4a77407563c9702092d4e56255" ||
        expectedToken.toLowerCase() !== "0x8deae7270200e6df9dfecfaed7c3407f4b2ebd38") {
      throw new Error("Existing SeasonManager recovery requires the exact previously verified SeasonManager and Season 1 token addresses.");
    }
    const managerCode = await ethers.provider.getCode(expectedManager);
    if (managerCode === "0x") throw new Error("Existing SeasonManager address has no contract code.");
    manager = await ethers.getContractAt("SeasonManager", expectedManager);
    const [managerOwner, count, season] = await Promise.all([
      manager.owner(), manager.seasonCount(), manager.seasons(expectedSeasonId)
    ]);
    const seasonTokenAddress = season.token || season[0];
    const seasonStartTime = season.startTime !== undefined ? season.startTime : season[1];
    const seasonEndTime = season.endTime !== undefined ? season.endTime : season[2];
    if (managerOwner.toLowerCase() !== deployer.address.toLowerCase() || count !== expectedSeasonId ||
        seasonTokenAddress.toLowerCase() !== expectedToken.toLowerCase() ||
        BigInt(seasonStartTime) !== expectedStart || BigInt(seasonEndTime) !== expectedEnd) {
      throw new Error("Existing SeasonManager/Season 1 state does not exactly match the previously verified deployment. No replacement manager or season will be created.");
    }
    const tokenCode = await ethers.provider.getCode(expectedToken);
    if (tokenCode === "0x") throw new Error("Existing Season 1 token has no contract code.");
    const seasonToken = await ethers.getContractAt("SeasonToken", expectedToken);
    const [tokenName, tokenSymbol, tokenDecimals, tokenSupply] = await Promise.all([
      seasonToken.name(), seasonToken.symbol(), seasonToken.decimals(), seasonToken.totalSupply()
    ]);
    if (tokenName !== "WORLD COLONIES Season 1" || tokenSymbol !== "WC-S1" ||
        Number(tokenDecimals) !== 18 || tokenSupply !== 0n) {
      throw new Error("Existing Season 1 token metadata or initial supply does not match the verified partial deployment.");
    }
    seasonId = expectedSeasonId;
    seasonStart = expectedStart;
    seasonTokenCreationTxHash = "0x79b1b8a3ffec010f592d397c7f726ca2c00a6d307186e9fbd4221b503b87c314";
    console.log("[RECOVERY_REUSED_SEASON_MANAGER] " + JSON.stringify({
      manager: expectedManager, seasonId: seasonId.toString(), token: expectedToken,
      startTime: expectedStart.toString(), endTime: expectedEnd.toString()
    }));
  } else {
    manager = await deployContract("SeasonManager", [deployer.address]);
    const seasonTx = await manager.createSeason("WORLD COLONIES Season 1", "WC-S1", seasonStart);
    await seasonTx.wait();
    seasonTokenCreationTxHash = seasonTx.hash.toLowerCase();
    seasonId = await manager.seasonCount();
  }`;
const seasonStartOccurrences = source.split(originalSeasonStart).length - 1;
const managerBlockOccurrences = source.split(originalManagerBlock).length - 1;
if (seasonStartOccurrences !== 1 || managerBlockOccurrences !== 1) {
  throw new Error("Expected exactly one original seasonStart and manager/season block; refusing recovery patch.");
}
const instrumentedSource = source.replace(originalDeployFunction, diagnosticDeployFunction + "\n\n" + diagnosticRetryHelper);
const recoveredSource = instrumentedSource
  .replace(originalSeasonStart, '  let seasonStart = BigInt(latest.timestamp) + seasonDelay;')
  .replace(originalManagerBlock, recoveredManagerBlock);
fs.writeFileSync(target, recoveredSource.replace(original, recovery), "utf8");
console.log("Recovery guard and per-contract deployment diagnostics applied. No blockchain action was performed.");
