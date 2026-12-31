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

## Fixed ETH thresholds — approved decision

At deployment, calculate the amount of native ETH equivalent to USD 2 using a trusted quote at that moment. Pass that wei amount as `minimumOperatorEth`. The contract stores the value and never calls an oracle or converts USD at runtime. Its USD equivalent naturally floats with the ETH market price.

`targetOperatorEth` is a separate fixed wei amount, strictly greater than the minimum. The administrative Safe can later update both values. No live oracle, Witnet router, feed ID, heartbeat or oracle secret is required.

The Keeper EOA has been created and funded with 0.0005 native ETH from the Operator EOA:
- Tx: `0x4fe262b72d187c40821e943c935cdfc91730ea09cf33d4bb9ef92e723c12c3f6`.
- The Keeper pays its own transaction gas and only calls the permissionless-to-authorized refill entry point. It does not custody treasury WLD or control recipients/configuration.

## Refill path

1. The keeper monitor reads the operator's native ETH balance and the on-chain fixed minimum/target.
2. If the operator balance is below `minimumOperatorEth`, the keeper quotes the WLD input needed to exceed `targetOperatorEth` by a configurable quote buffer (default 1%, bounded to 0–5%). The on-chain minimum output remains the exact ETH shortfall, so the buffer protects against quote/router rounding and small price movement without weakening the target.
3. GasReserve pulls only the exact WLD shortfall from the fixed Development treasury using a finite allowance and on-chain caps.
4. The reviewed adapter swaps WLD → WETH through World Chain Uniswap V3 SwapRouter02 and unwraps WETH → native ETH.
5. GasReserve forwards native ETH only to the immutable Operator EOA.

The contract enforces keeper authorization, fixed treasury and operator, per-refill and daily WLD caps, cooldown, minimum native-ETH output, pause, non-reentrancy and Safe-only configuration/recovery. The keeper cannot change the keeper address, adapter, thresholds, limits, treasury or recipient.

## Operational constraints

- The Keeper requires native ETH to submit transactions. Its current initial balance is 0.0005 ETH; monitor this balance and replenish it manually when needed. No automated keeper self-funding is assumed.
- The Operator also needs native ETH to pay its own application gas.
- If the keeper has no ETH, no autonomous refill can be triggered. A contract cannot wake itself up.
- The WLD allowance must be finite and limited to the approved gas budget. Do not approve unlimited WLD.
- No Mainnet deployment, token approval, swap, or Safe operation is authorized by this document.

## Verification required before activation

1. Unit tests: fixed thresholds, below/above threshold, Safe threshold updates, exact Development WLD pull, exact adapter spend, output and recipient, daily/per-refill caps, cooldown, pause, recovery, reentrancy and unauthorized access.
2. World Chain Mainnet fork: verify Factory.getPool, candidate WLD/WETH pool, fee tier, SwapRouter02, WETH unwrap and native ETH receipt.
3. Operational tests: keeper gas depletion, operator low balance, failed swap, slippage, insufficient WLD/allowance, and paused contract.
4. Deploy adapter and GasReserve only after reviewing exact addresses and constructor parameters; prepare Safe batches for adapter binding and finite treasury allowance.

## Commands

From `contracts/`:
- `npm test`
- `npm run test:gas-reserve-keeper`
- `npm run test:gas-reserve-worldchain-fork` (requires the opt-in Mainnet fork RPC configuration).
- `npm run prepare:gas-reserve-deployment` (requires the one-time `ETH_USD_PRICE_USD` quote plus explicit thresholds/limits and addresses; prints constructor arguments only).
- `npm run test:gas-reserve-deployment`
- `npm run prepare:gas-reserve-safe-batches` (prepares transactions only; does not sign or broadcast).
- `npm run keeper:gas-reserve`

Keeper environment:
- Required: `GAS_RESERVE_ADDRESS`, `GAS_RESERVE_KEEPER_PRIVATE_KEY`, `WORLDCHAIN_RPC_URL`.
- Optional: `WORLDCHAIN_UNISWAP_V3_QUOTER`, `GAS_RESERVE_ALERT_WEBHOOK`, `GAS_RESERVE_QUOTE_BUFFER_BPS` (integer 0–500; default 100 = 1%).
- Store the Keeper private key only in the hosting provider's secret manager. Never use the Safe signer's or Operator's key.

## Status

The Keeper EOA is confirmed and funded. The fixed-ETH implementation has been committed to the feature branch, but the system is not deployed or active. Constructor deployment parameters, adapter binding, finite WLD approval, full CI and Mainnet fork verification remain outstanding. No live transaction is authorized by this specification.


## Deployment argument preparation

The deployment preparation script converts the one-time `ETH_USD_PRICE_USD` input into the fixed USD 2-equivalent wei minimum. It requires explicit `GAS_RESERVE_TARGET_ETH`, per-refill and daily WLD caps, cooldown, Safe, WLD, Development treasury, Operator, Keeper and adapter addresses. It prints the constructor arguments but never deploys, signs or broadcasts. The quote source and timestamp must be reviewed and recorded by the operator preparing the deployment.
