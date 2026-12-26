const { JsonRpcProvider, Contract, ContractFactory, Interface, isAddress } = require("ethers");
const artifact = require("../artifacts/contracts/seasonal/RankingEngine.sol/RankingEngine.json");

const RPC = process.env.WORLDCHAIN_SEPOLIA_RPC_URL || "https://worldchain-sepolia.g.alchemy.com/public";
const MANAGER = "0x7D0D5bDe2A073b4A77407563c9702092d4E56255";
const EXPECTED_CHAIN_ID = 4801;
const SEASON_ID = 1;
const MAX_WINNERS = 30;

const managerAbi = [
  "function owner() view returns (address)",
  "function seasonCount() view returns (uint256)",
  "function seasons(uint256) view returns (address token,uint64 startTime,uint64 endTime)",
  "function seasonState(uint256) view returns (uint8)",
  "function phaseAt(uint256,uint64) view returns (uint8)"
];
const tokenAbi = [
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function totalSupply() view returns (uint256)"
];

function errorInfo(error, iface) {
  const data = error.data || error.info?.error?.data || error.error?.data || null;
  let decoded = null;
  if (typeof data === "string") {
    try {
      const parsed = iface.parseError(data);
      if (parsed) decoded = { name: parsed.name, args: Array.from(parsed.args, String) };
    } catch {}
  }
  return { code: error.code ?? null, shortMessage: error.shortMessage ?? null, message: error.message ?? null, data, decoded };
}

(async () => {
  const provider = new JsonRpcProvider(RPC, EXPECTED_CHAIN_ID, { staticNetwork: true });
  try {
    const [network, blockNumber, managerCode] = await Promise.all([
      provider.getNetwork(), provider.getBlockNumber(), provider.getCode(MANAGER)
    ]);
    if (Number(network.chainId) !== EXPECTED_CHAIN_ID) throw new Error("Unexpected chain ID");
    if (managerCode === "0x") throw new Error("SeasonManager has no code at expected address");

    const manager = new Contract(MANAGER, managerAbi, provider);
    const [owner, seasonCount, season] = await Promise.all([
      manager.owner(), manager.seasonCount(), manager.seasons(SEASON_ID)
    ]);
    const tokenAddress = season.token;
    const report = {
      mode: "READ_ONLY",
      chainId: Number(network.chainId),
      blockNumber,
      seasonManager: MANAGER,
      managerCodeBytes: (managerCode.length - 2) / 2,
      owner,
      seasonCount: seasonCount.toString(),
      season: {
        id: SEASON_ID,
        token: tokenAddress,
        startTime: season.startTime.toString(),
        endTime: season.endTime.toString(),
        validTokenAddress: isAddress(tokenAddress) && tokenAddress !== "0x0000000000000000000000000000000000000000",
        validTimeRange: season.endTime > season.startTime
      }
    };

    if (report.season.validTokenAddress) {
      const tokenCode = await provider.getCode(tokenAddress);
      report.season.tokenCodeBytes = (tokenCode.length - 2) / 2;
      if (tokenCode !== "0x") {
        const token = new Contract(tokenAddress, tokenAbi, provider);
        const [name, symbol, decimals, totalSupply] = await Promise.all([
          token.name(), token.symbol(), token.decimals(), token.totalSupply()
        ]);
        report.season.tokenMetadata = { name, symbol, decimals: Number(decimals), totalSupply: totalSupply.toString() };
      }
    }

    if (report.season.validTokenAddress && report.season.validTimeRange) {
      const [state, phase] = await Promise.all([
        manager.seasonState(SEASON_ID), manager.phaseAt(SEASON_ID, season.startTime)
      ]);
      report.season.seasonState = Number(state);
      report.season.phaseAtStart = Number(phase);
    }

    const rankingInterface = new Interface(artifact.abi);
    try {
      const previousError = rankingInterface.parseError("0xd40820c3");
      report.previousFailureSelector = previousError
        ? { selector: "0xd40820c3", name: previousError.name, args: Array.from(previousError.args, String) }
        : { selector: "0xd40820c3", name: "NOT_FOUND_IN_RANKINGENGINE_ABI" };
    } catch {
      report.previousFailureSelector = { selector: "0xd40820c3", name: "NOT_FOUND_IN_RANKINGENGINE_ABI" };
    }

    const factory = new ContractFactory(artifact.abi, artifact.bytecode);
    const deployment = await factory.getDeployTransaction(MANAGER, SEASON_ID, MAX_WINNERS);
    report.rankingConstructorProbe = { from: owner, seasonId: SEASON_ID, maxWinners: MAX_WINNERS, mode: "eth_call + estimateGas only" };
    try {
      const [estimate, callResult] = await Promise.all([
        provider.estimateGas({ from: owner, data: deployment.data, value: 0 }),
        provider.call({ from: owner, data: deployment.data, value: 0 })
      ]);
      report.rankingConstructorProbe.estimateGas = estimate.toString();
      report.rankingConstructorProbe.ethCall = "success";
      report.rankingConstructorProbe.returnDataBytes = (callResult.length - 2) / 2;
    } catch (error) {
      report.rankingConstructorProbe.failure = errorInfo(error, rankingInterface);
    }


    const managerEventInterface = new Interface([
      "event SeasonCreated(uint256 indexed seasonId,address indexed token,uint64 startTime,uint64 endTime)"
    ]);
    const fromBlock = 38890374;
    const toBlock = Math.min(blockNumber, fromBlock + 12);
    const seasonLogs = await provider.getLogs({ address: MANAGER, fromBlock, toBlock });
    report.historicalWindow = { fromBlock, toBlock, seasonCreatedEvents: [] };
    for (const log of seasonLogs) {
      try {
        const parsed = managerEventInterface.parseLog(log);
        if (parsed?.name === "SeasonCreated") {
          report.historicalWindow.seasonCreatedEvents.push({
            blockNumber: log.blockNumber,
            transactionHash: log.transactionHash,
            seasonId: parsed.args.seasonId.toString(),
            token: parsed.args.token,
            startTime: parsed.args.startTime.toString(),
            endTime: parsed.args.endTime.toString()
          });
        }
      } catch {}
    }

    report.historicalWindow.constructorCalls = [];
    const historicalBlocks = Array.from(
      new Set([fromBlock, ...Array.from({ length: toBlock - fromBlock + 1 }, (_, i) => fromBlock + i), blockNumber])
    );
    for (const historicalBlock of historicalBlocks) {
      try {
        const historicalSeason = await manager.seasons(SEASON_ID, { blockTag: historicalBlock });
        const result = await provider.call(
          { from: owner, data: deployment.data, value: 0 },
          historicalBlock
        );
        report.historicalWindow.constructorCalls.push({
          blockNumber: historicalBlock,
          token: historicalSeason.token,
          startTime: historicalSeason.startTime.toString(),
          endTime: historicalSeason.endTime.toString(),
          result: "success",
          returnDataBytes: (result.length - 2) / 2
        });
      } catch (error) {
        report.historicalWindow.constructorCalls.push({
          blockNumber: historicalBlock,
          result: "reverted",
          failure: errorInfo(error, rankingInterface)
        });
      }
    }

    console.log(JSON.stringify(report, null, 2));
    if (!report.season.validTokenAddress || !report.season.validTimeRange || !report.season.tokenCodeBytes) process.exitCode = 2;
  } finally {
    await provider.destroy();
  }
})().catch(error => {
  console.error("READ_ONLY_DIAGNOSTIC_FAILED", error.shortMessage || error.message || error);
  process.exitCode = 1;
});
