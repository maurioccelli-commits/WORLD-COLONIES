const { ethers } = require("ethers");

const WORLD_CHAIN_ID = 480n;
const DEFAULT_RPC = "https://worldchain-mainnet.g.alchemy.com/public";
const DEFAULT_QUOTER = "0x10158D43e6cc414deE1Bd1eB0EfC6a5cBCfF244c";
const DEFAULT_WLD = "0x2cFc85d8E48F8EAB294be644d9E25C3030863003";
const DEFAULT_WETH = "0x4200000000000000000000000000000000000006";
const DEFAULT_ROUTER = "0x091AD9e2e6e5eD44c1c66dB50e49A601F9f36cF6";
const DEFAULT_WITNET_ROUTER = "0x1111AbA2164AcdC6D291b08DfB374280035E1111";
const EXPECTED_POOL_FEE = 3000n;
const ETH_USD_FEED_ID = "0x3d15f7018db5cc80838b684361aaa100bfadf8a11e02d5c1c92e9c6af47626c8";
const MAX_ORACLE_AGE = 26 * 60 * 60;

const RESERVE_ABI = [
  "function operator() view returns (address)",
  "function keeper() view returns (address)",
  "function wld() view returns (address)",
  "function developmentTreasury() view returns (address)",
  "function ethUsdFeed() view returns (address)",
  "function adapter() view returns (address)",
  "function minimumOperatorUsd() view returns (uint256)",
  "function targetOperatorUsd() view returns (uint256)",
  "function maxWldPerRefill() view returns (uint256)",
  "function maxWldPerDay() view returns (uint256)",
  "function cooldownSeconds() view returns (uint256)",
  "function lastRefillAt() view returns (uint256)",
  "function spentToday() view returns (uint256)",
  "function spendingDay() view returns (uint256)",
  "function paused() view returns (bool)",
  "function refill(uint256 amountWldIn,uint256 minEthOut,uint256 deadline) returns (uint256)"
];
const ERC20_ABI = ["function balanceOf(address) view returns (uint256)", "function allowance(address,address) view returns (uint256)"];
const FEED_ABI = [
  "function valueFor(bytes32 currencyPairId) view returns (int256 value,uint256 timestamp,uint256 status)"
];
const ADAPTER_ABI = [
  "function poolFee() view returns (uint24)",
  "function weth() view returns (address)",
  "function router() view returns (address)"
];
const QUOTER_ABI = [
  "function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96) params) returns (uint256 amountOut,uint160 sqrtPriceX96After,uint32 initializedTicksCrossed,uint256 gasEstimate)"
];

function minBigInt(...values) {
  return values.reduce((a, b) => a < b ? a : b);
}

function ethToUsd6(weiAmount, price, feedDecimals) {
  return weiAmount * price * 1_000_000n / (10n ** 18n * (10n ** BigInt(feedDecimals)));
}

function usd6ToWei(usd6, price, feedDecimals) {
  return usd6 * 10n ** 18n * (10n ** BigInt(feedDecimals)) / (price * 1_000_000n);
}

async function quoteOutput(quoter, tokenIn, tokenOut, fee, amountIn) {
  const result = await quoter.quoteExactInputSingle.staticCall({
    tokenIn, tokenOut, amountIn, fee, sqrtPriceLimitX96: 0
  });
  return result.amountOut ?? result[0];
}

async function findMinimumInput(quoter, tokenIn, tokenOut, fee, maxInput, requiredOutput) {
  if (maxInput <= 0n) throw new Error("No WLD budget available");
  const maxOutput = await quoteOutput(quoter, tokenIn, tokenOut, fee, maxInput);
  if (maxOutput < requiredOutput) throw new Error("Available WLD cannot reach the operator target");
  let low = 1n;
  let high = maxInput;
  for (let i = 0; i < 64 && low < high; i++) {
    const mid = (low + high) / 2n;
    const output = await quoteOutput(quoter, tokenIn, tokenOut, fee, mid);
    if (output >= requiredOutput) high = mid;
    else low = mid + 1n;
  }
  return low;
}

async function notify(message) {
  const url = process.env.GAS_RESERVE_ALERT_WEBHOOK;
  if (!url) return;
  try {
    await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: message, service: "world-colonies-gas-reserve" })
    });
  } catch (error) {
    process.stderr.write(`GasReserve alert delivery failed: ${error.message}\n`);
  }
}

async function main() {
  const rpcUrl = process.env.WORLDCHAIN_RPC_URL || DEFAULT_RPC;
  const reserveAddress = process.env.GAS_RESERVE_ADDRESS;
  const privateKey = process.env.GAS_RESERVE_KEEPER_PRIVATE_KEY;
  if (!reserveAddress || !privateKey) throw new Error("Missing GAS_RESERVE_ADDRESS or GAS_RESERVE_KEEPER_PRIVATE_KEY");

  const provider = new ethers.JsonRpcProvider(rpcUrl);
  const network = await provider.getNetwork();
  if (network.chainId !== WORLD_CHAIN_ID) throw new Error(`Wrong chain ID: ${network.chainId}`);

  const wallet = new ethers.Wallet(privateKey, provider);
  const reserveCode = await provider.getCode(reserveAddress);
  if (reserveCode === "0x") throw new Error("GasReserve contract has no code at configured address");

  const reserve = new ethers.Contract(reserveAddress, RESERVE_ABI, wallet);
  const [operator, configuredKeeper, wldAddress, developmentTreasury, feedAddress, adapterAddress, minUsd, targetUsd,
    maxPerRefill, maxPerDay, cooldown, lastRefillAt, spentToday, spendingDay, paused] = await Promise.all([
    reserve.operator(), reserve.keeper(), reserve.wld(), reserve.developmentTreasury(), reserve.ethUsdFeed(), reserve.adapter(),
    reserve.minimumOperatorUsd(), reserve.targetOperatorUsd(), reserve.maxWldPerRefill(),
    reserve.maxWldPerDay(), reserve.cooldownSeconds(), reserve.lastRefillAt(),
    reserve.spentToday(), reserve.spendingDay(), reserve.paused()
  ]);

  if (ethers.getAddress(configuredKeeper) !== ethers.getAddress(wallet.address)) {
    throw new Error("Keeper signer does not match the Safe-configured keeper address");
  }
  if (paused) return console.log(JSON.stringify({ status: "paused" }));

  const [block, operatorBalance, round, adapterWeth, fee, adapterRouter] = await Promise.all([
    provider.getBlock("latest"),
    provider.getBalance(operator),
    new ethers.Contract(feedAddress, FEED_ABI, provider).valueFor(ETH_USD_FEED_ID),
    new ethers.Contract(adapterAddress, ADAPTER_ABI, provider).weth(),
    new ethers.Contract(adapterAddress, ADAPTER_ABI, provider).poolFee(),
    new ethers.Contract(adapterAddress, ADAPTER_ABI, provider).router()
  ]);
  const [answer, updatedAt, status] = round;
  if (answer <= 0n || updatedAt === 0n || updatedAt > BigInt(block.timestamp) ||
      BigInt(block.timestamp) - updatedAt > BigInt(MAX_ORACLE_AGE) || status !== 200n) {
    throw new Error("Witnet ETH/USD oracle is stale or invalid");
  }

  if (ethers.getAddress(wldAddress) !== ethers.getAddress(DEFAULT_WLD) ||
      ethers.getAddress(adapterWeth) !== ethers.getAddress(DEFAULT_WETH) ||
      ethers.getAddress(adapterRouter) !== ethers.getAddress(DEFAULT_ROUTER) ||
      ethers.getAddress(feedAddress) !== ethers.getAddress(DEFAULT_WITNET_ROUTER) ||
      fee !== EXPECTED_POOL_FEE) {
    throw new Error("GasReserve token, oracle or Uniswap adapter does not match the verified World Chain configuration");
  }

  const price = answer;
  const feedDecimals = 6;
  const operatorUsd = ethToUsd6(operatorBalance, price, feedDecimals);
  if (operatorUsd >= minUsd) {
    return console.log(JSON.stringify({ status: "healthy", operatorUsd6: operatorUsd.toString() }));
  }

  const day = BigInt(block.timestamp) / 86400n;
  const dailySpent = spendingDay === day ? spentToday : 0n;
  const dailyRemaining = maxPerDay > dailySpent ? maxPerDay - dailySpent : 0n;
  const wld = new ethers.Contract(wldAddress, ERC20_ABI, provider);
  const [reserveWld, developmentWld, developmentAllowance] = await Promise.all([
    wld.balanceOf(reserveAddress),
    wld.balanceOf(developmentTreasury),
    wld.allowance(developmentTreasury, reserveAddress)
  ]);
  const pullableDevelopmentWld = minBigInt(developmentWld, developmentAllowance);
  const amountLimit = minBigInt(maxPerRefill, dailyRemaining, reserveWld + pullableDevelopmentWld);
  const targetWei = usd6ToWei(targetUsd, price, feedDecimals);
  const requiredEth = targetWei > operatorBalance ? targetWei - operatorBalance : 0n;

  if (requiredEth === 0n || amountLimit === 0n) {
    const message = "GasReserve needs attention: target or Development treasury WLD balance/allowance is insufficient.";
    await notify(message);
    throw new Error(message);
  }
  if (BigInt(block.timestamp) < lastRefillAt + cooldown) {
    return console.log(JSON.stringify({ status: "cooldown", retryAfter: (lastRefillAt + cooldown).toString() }));
  }

  const quoterAddress = process.env.WORLDCHAIN_UNISWAP_V3_QUOTER || DEFAULT_QUOTER;
  const quoter = new ethers.Contract(quoterAddress, QUOTER_ABI, provider);
  const amountIn = await findMinimumInput(quoter, wldAddress, adapterWeth, fee, amountLimit, requiredEth);
  const deadline = BigInt(block.timestamp) + 120n;
  const tx = await reserve.refill(amountIn, requiredEth, deadline);
  const receipt = await tx.wait();
  const result = {
    status: "refilled",
    txHash: receipt.hash,
    operator: ethers.getAddress(operator),
    wldSpent: amountIn.toString(),
    ethTargeted: requiredEth.toString(),
    operatorBalanceAfter: (await provider.getBalance(operator)).toString()
  };
  console.log(JSON.stringify(result));
  await notify(`World Colonies gas reserve refill confirmed: ${receipt.hash}`);
}

if (require.main === module) {
  main().catch(async error => {
    process.stderr.write(`GasReserve keeper error: ${error.message}\n`);
    await notify(`World Colonies GasReserve keeper error: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = { ethToUsd6, usd6ToWei, findMinimumInput, minBigInt };
