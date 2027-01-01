# Automatic Gas Reserve — World Chain Mainnet

## Approved configuration

- Chain: World Chain Mainnet, chain ID 480.
- Gas asset: native ETH.
- Operator EOA: `0x289Eb5E14F2679c1824E2FcE51Ebee6f033f4e6f`.
- Keeper EOA: `0x05db2339B2c885CDfB3D8D3b3119653F1E9C4102`.
- Administrative Safe (only Safe): `0x9980305c44450fC469b307640F6861eCE6Ec2cA2`.
- Safe signer EOA: `0xB893c1812872C9fAae545c58212b26b5929B96f8`.
- Development treasury EOA: `0x25c587dD6a9bF67711f8Aa79Fcd5B7690C39F73b`.
- Creator treasury EOA: `0xf22CdB442E02d6131dEF099fa8f0DA59fEd62564`.
- Allocation source: only the 12.5% Development & Operations budget. Prize (72.5%), creator (10%) and liquidity (5%) funds are excluded.
- Wallet registry: `docs/WALLET_REGISTRY.md`.

## Fixed ETH thresholds and approved spending limits

The approved operating policy is:

- Minimum Operator balance: **USD 2 equivalent in native ETH**.
- Refill target: **USD 5 equivalent in native ETH**.
- Maximum WLD per refill: **5 WLD**.
- Maximum WLD spend per UTC calendar day: **10 WLD**.
- Minimum cooldown between refills: **21,600 seconds (6 hours)**.
- Finite Development treasury WLD allowance: **30 WLD**.

At deployment preparation, use one trusted ETH/USD quote and convert both USD thresholds into fixed wei values. The contract stores those values; it never calls an oracle or converts USD at runtime. Their USD equivalents naturally float with the ETH market price. The preparation script accepts `ETH_USD_PRICE_USD` and `GAS_RESERVE_TARGET_USD=5`, and computes the USD 2 minimum and USD 5 target from the same quote. The administrative Safe can later update the thresholds and caps.

The 30 WLD allowance is a finite approval ceiling, not a transfer or an immediate spend. Actual refills remain bounded by 5 WLD per refill and 10 WLD per UTC calendar day; the contract resets this counter at UTC day boundaries, not on a rolling 24-hour basis. No live oracle, Witnet router, feed ID, heartbeat or oracle secret is required.

The Keeper EOA has been created and funded with 0.0005 native ETH from the Operator EOA:
- Tx: `0x4fe262b72d187c40821e943c935cdfc91730ea09cf33d4bb9ef92e723c12c3f6`.
- The Keeper pays its own transaction gas and only calls the authorized refill entry point. It does not custody treasury WLD or control recipients/configuration.

## Refill path

1. The keeper monitor reads the operator's native ETH balance and the on-chain fixed minimum/target.
2. If the operator balance is below `minimumOperatorEth`, the keeper quotes the WLD input needed to reach `targetOperatorEth` with a configurable quote buffer (default 1%, bounded to 0–5%). The on-chain minimum output remains the exact ETH shortfall.
3. GasReserve pulls only the exact WLD shortfall from the fixed Development treasury using a finite allowance and on-chain caps.
4. The adapter swaps WLD → WETH through World Chain Uniswap V3 SwapRouter02 and unwraps WETH → native ETH.
5. GasReserve forwards native ETH only to the immutable Operator EOA.

The contract enforces keeper authorization, fixed treasury and operator, per-refill and daily WLD caps, cooldown, minimum native-ETH output, pause, non-reentrancy and Safe-only configuration/recovery. The keeper cannot change the keeper address, adapter, thresholds, limits, treasury or recipient.

## Operational constraints

- The Keeper requires native ETH to submit transactions. Its initial funding was 0.0005 ETH; monitor its balance and replenish it manually when needed. No automated keeper self-funding is assumed.
- The Operator also needs native ETH to pay its own application gas.
- If the Keeper has no ETH, no autonomous refill can be triggered. A contract cannot wake itself up.
- The WLD allowance must be finite and limited to the approved gas budget. Do not approve unlimited WLD.
- The Development treasury is an EOA. Its finite WLD approval must be sent by that EOA; the administrative Safe batch configures the adapter. The Creator treasury never approves or funds GasReserve.
- No Mainnet deployment, token approval, swap, or Safe operation is authorized by this document.

## Verification status

**Automated checks completed successfully** in GitHub Actions run `53006505709` at commit `92ce0a65e4ca082d0c7525fa4ba5c2d6570685a4`:
- Solidity compilation and full unit tests, including GasReserve fixed-threshold and authorization/cap checks.
- GasReserve deployment-argument preparation tests.
- Safe transaction batch and administrator owner-type checks.
- World Chain Mainnet fork deployment simulation and report validation.
- GasReserve WLD → WETH → native ETH fork integration, including ETH delivery to Operator.
- Populated-season and 1,000-plot Mainnet fork benchmarks.
- 100-player and 1,000-player local EVM execution benchmarks (not World Chain fee quotes).
- Isolated Devnet dependency audit and modular host validation.
- Ranking stress, scalable season, upgrade-spending and combat benchmark smoke tests.

**Still required before activation**:
1. Generate and independently review the final constructor arguments with the deployment-time ETH/USD quote, target ETH, WLD caps, cooldown and confirmed addresses.
2. Deploy adapter and GasReserve only after that review; deployment is a separate explicit authorization.
3. Prepare and review the Safe adapter-binding batch and the Development EOA's finite WLD approval amount. The EOA approval is a separate signature/transaction.
4. Configure the Keeper as a periodically scheduled service using its secret manager; test monitoring, alerts, low Keeper balance and recovery behavior.
5. Before activation, repeat the opt-in fork test against the exact production pool/router configuration and verify all addresses/bytecode.

Passing CI and fork simulations do not mean contracts are deployed or operational. No deployment, approval, swap, Safe signature or Mainnet game operation has been performed or authorized.

## Commands

From `contracts/`:
- `npm test`
- `npm run test:gas-reserve-keeper`
- `npm run test:gas-reserve-worldchain-fork` (requires the opt-in Mainnet fork RPC configuration).
- `npm run prepare:gas-reserve-deployment` (requires the one-time `ETH_USD_PRICE_USD` quote plus explicit thresholds/limits and addresses; prints constructor arguments only).
- `npm run test:gas-reserve-deployment`
- `npm run prepare:gas-reserve-safe-batches` (prepares transactions only; does not sign or broadcast).
- `npm run keeper:gas-reserve`

## Keeper environment

- Required: `GAS_RESERVE_ADDRESS`, `GAS_RESERVE_KEEPER_PRIVATE_KEY`, `WORLDCHAIN_RPC_URL`.
- Optional: `WORLDCHAIN_UNISWAP_V3_QUOTER`, `GAS_RESERVE_ALERT_WEBHOOK`, `GAS_RESERVE_QUOTE_BUFFER_BPS` (integer 0–500; default 100 = 1%).
- Store the Keeper private key only in the hosting provider's secret manager. Never use the Safe signer's or Operator's key.

## Deployment argument preparation

The preparation script converts the one-time `ETH_USD_PRICE_USD` input into fixed USD 2 minimum and USD 5 target wei thresholds. It uses `GAS_RESERVE_TARGET_USD=5` (or an explicitly calculated `GAS_RESERVE_TARGET_ETH` override), per-refill and daily WLD caps, cooldown, Safe, WLD, Development treasury, Operator, Keeper and adapter addresses. It prints constructor arguments but never deploys, signs or broadcasts. Record the quote source and timestamp and review every argument before deployment.

## Railway Keeper automation

Railway is the selected production host for the Keeper. The GitHub Actions schedule is not the production execution path and must not be activated.

- Deploy the one-shot command `npm run keeper:gas-reserve` as a Railway Cron Job.
- Schedule: `*/5 * * * *` (UTC; Railway requires at least five minutes between scheduled runs).
- Required Railway service secrets: `GAS_RESERVE_ADDRESS`, `GAS_RESERVE_KEEPER_PRIVATE_KEY`, `WORLDCHAIN_RPC_URL`.
- Optional Railway variables: `WORLDCHAIN_UNISWAP_V3_QUOTER`, `GAS_RESERVE_QUOTE_BUFFER_BPS` (default 100 = 1%).
- Optional secret: `GAS_RESERVE_ALERT_WEBHOOK`.
- The service must exit after each check; it must not run as a permanent worker. The Keeper closes its RPC provider in a `finally` block so healthy, paused, cooldown and error paths release the connection.
- Keep the Cron Job disabled until the adapter and GasReserve are deployed, Safe configuration is verified, and the Development treasury has approved the finite WLD allowance. Run one manual check and inspect its logs before enabling the schedule.

The Keeper private key must be entered directly in Railway's encrypted service variables. It must never be committed or pasted into chat. Do not use the Safe signer's, Operator's, Development treasury's or Creator treasury's private key.

Railway Cron Jobs use UTC, require at least five minutes between runs and skip a scheduled execution if the previous run has not exited. See https://docs.railway.com/cron-jobs.
