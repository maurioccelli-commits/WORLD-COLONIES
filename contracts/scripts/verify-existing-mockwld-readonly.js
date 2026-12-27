"use strict";

const { JsonRpcProvider, id, ZeroAddress, zeroPadValue, formatUnits } = require("ethers");

const RPC_URL = process.env.WORLDCHAIN_SEPOLIA_RPC_URL || "https://worldchain-sepolia.g.alchemy.com/public";
const TOKEN = "0x40EAbFb5f1a04A810AaBe995C3F70a153AD6aAA7";
const DEPLOYER = "0xB893c1812872C9fAae545c58212b26b5929B96f8";
const EXPECTED = 1_000_000n * 10n ** 18n;
const SCAN_FROM_BLOCK = Number(process.env.MOCKWLD_SCAN_FROM_BLOCK || "38881000");
const CONFIGURED_SCAN_TO_BLOCK = process.env.MOCKWLD_SCAN_TO_BLOCK;
const TRANSFER_TOPIC = id("Transfer(address,address,uint256)");
const ZERO_TOPIC = zeroPadValue(ZeroAddress, 32).toLowerCase();

async function getLogsWithRetry(provider, filter) {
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
}

async function main() {
  const provider = new JsonRpcProvider(RPC_URL, 4801);
  try {
    const network = await provider.getNetwork();
    if (network.chainId !== 4801n) throw new Error("RPC chain ID mismatch; expected World Chain Sepolia (4801).");

    const code = await provider.getCode(TOKEN);
    if (code === "0x") throw new Error("No contract code exists at the expected MockWLD address.");

    const abi = [
      "function name() view returns (string)",
      "function symbol() view returns (string)",
      "function decimals() view returns (uint8)",
      "function totalSupply() view returns (uint256)",
      "function balanceOf(address) view returns (uint256)"
    ];
    const token = new (require("ethers").Contract)(TOKEN, abi, provider);
    const [name, symbol, decimals, totalSupply, deployerBalance, latestBlock] = await Promise.all([
      token.name(), token.symbol(), token.decimals(), token.totalSupply(),
      token.balanceOf(DEPLOYER), provider.getBlockNumber()
    ]);

    const scanToBlock = CONFIGURED_SCAN_TO_BLOCK === undefined ? latestBlock : Number(CONFIGURED_SCAN_TO_BLOCK);
    if (!Number.isSafeInteger(SCAN_FROM_BLOCK) || !Number.isSafeInteger(scanToBlock) ||
        SCAN_FROM_BLOCK < 0 || scanToBlock < SCAN_FROM_BLOCK || scanToBlock > latestBlock) {
      throw new Error("Invalid mint-event scan block range.");
    }

    let mintedTotal = 0n;
    let mintedToDeployer = 0n;
    let mintEventCount = 0;
    let deployerMintEventCount = 0;
    const mintEvents = [];

    // The public Alchemy endpoint has a narrow eth_getLogs range allowance.
    // Query in ten-block windows, without a signer or any transaction method.
    for (let from = SCAN_FROM_BLOCK; from <= scanToBlock; from += 10) {
      const to = Math.min(from + 9, scanToBlock);
      const logs = await getLogsWithRetry(provider, {
        address: TOKEN,
        fromBlock: from,
        toBlock: to,
        topics: [TRANSFER_TOPIC, ZERO_TOPIC]
      });
      for (const log of logs) {
        const recipient = "0x" + log.topics[2].slice(-40);
        const amount = BigInt(log.data);
        mintedTotal += amount;
        mintEventCount++;
        if (recipient.toLowerCase() === DEPLOYER.toLowerCase()) {
          mintedToDeployer += amount;
          deployerMintEventCount++;
        }
        mintEvents.push({
          blockNumber: log.blockNumber,
          transactionHash: log.transactionHash,
          recipient,
          amount: formatUnits(amount, 18)
        });
      }
    }

    const checks = {
      network: network.chainId === 4801n,
      contractCode: code !== "0x",
      name: name === "Mock WLD",
      symbol: symbol === "mWLD",
      decimals: Number(decimals) === 18,
      totalSupply: totalSupply === EXPECTED,
      deployerBalance: deployerBalance === EXPECTED,
      mintHistoryTotal: mintedTotal === EXPECTED,
      mintHistoryToDeployer: mintedToDeployer === EXPECTED,
      exactlyOneMintEvent: mintEventCount === 1 && deployerMintEventCount === 1
    };

    const report = {
      network: "World Chain Sepolia",
      chainId: Number(network.chainId),
      token: TOKEN,
      deployer: DEPLOYER,
      latestBlock,
      mintHistoryScan: { fromBlock: SCAN_FROM_BLOCK, toBlock: scanToBlock, latestBlockAtVerification: latestBlock, note: "scans the complete configured history window through the latest block; current totalSupply is also checked at latest block" },
      tokenMetadata: { name, symbol, decimals: Number(decimals) },
      totalSupply: formatUnits(totalSupply, 18),
      deployerBalance: formatUnits(deployerBalance, 18),
      mintEvents,
      checks
    };
    console.log(JSON.stringify(report, null, 2));

    const failed = Object.entries(checks).filter(([, passed]) => !passed);
    if (failed.length) {
      throw new Error("Read-only MockWLD verification failed: " + failed.map(([key]) => key).join(", "));
    }
    console.log("PASS: existing MockWLD metadata, supply, deployer balance and scanned mint history match the expected test allocation.");
  } finally {
    await provider.destroy();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
