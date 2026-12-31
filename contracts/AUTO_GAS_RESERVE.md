# Automatic Gas Reserve — World Chain Mainnet

## Approved operating target

- Chain: World Chain Mainnet (chain ID 480).
- Gas asset: native ETH only. The operator is an EOA and receives native ETH.
- Operator EOA: `0x289Eb5E14F2679c1824E2FcE51Ebee6f033f4e6f`.
- Administrative Safe: `0x9980305c44450fC469b307640F6861eCE6Ec2cA2`.
- Administrative signer EOA: `0xB893c1812872C9fAae545c58212b26b5929B96f8`.
- Development treasury EOA: `0x25c587dD6a9bF67711f8Aa79Fcd5B7690C39F73b`.
- Creator treasury EOA: `0xf22CdB442E02d6131dEF099fa8f0DA59fEd62564`.
- Funding source: only the Development & Operations allocation (12.5% of eligible game revenue); never prize funds (72.5%), creator funds (10%), or liquidity allocation (5%).
- The dedicated keeper EOA is not yet selected; it must be distinct from the operator and administrative signer.
- Full wallet inventory: `docs/WALLET_REGISTRY.md`.
- Refill trigger: operator native-ETH balance falls below a fixed `minimumOperatorEth` amount. At deployment, calculate the ETH amount equivalent to USD 2 using the then-current ETH/USD quote and pass that wei amount to the constructor. Store the amount; do not query an oracle at runtime.
- The administrative Safe can later change the minimum ETH amount. Because it is fixed in ETH, its USD equivalent will move with the market price.
- Refill target is a separate fixed ETH amount, greater than the minimum, configurable by the Safe. The production value remains to be selected.
- Initial pilot operator funding has already been sent separately: 0.00375 ETH (transaction `0x261bf62d378b372726697f7f54dad6aa89c17ac2542e05f8e48319719db925ea`).

## Required transaction path

1. A permissionless/keeper monitor reads the operator's native ETH balance and the fixed minimum/target ETH values from GasReserve.
2. When balance is below the fixed minimum ETH threshold, the keeper requests a refill.
3. GasReserve automatically pulls only the exact WLD shortfall from the fixed Development treasury using a pre-approved, capped ERC-20 allowance. The keeper never holds or transfers Development WLD.
4. A reviewed Uniswap adapter swaps WLD for **native ETH** (not WETH). The adapter must use the canonical World Chain Uniswap deployment and a verified WLD/ETH pool/router path; it must not assume that a WLD/WETH pool returns native ETH.
5. The GasReserve contract forwards native ETH to the single allowlisted operator EOA.
6. The contract enforces per-refill and rolling daily limits, minimum native-ETH output/slippage, a cooldown, pause, and non-reentrancy. No price oracle is required. Safe controls configuration and emergency pause; keeper cannot change destinations, limits, treasury, oracle, or adapter.

## Important implementation constraints

- The minimum is intentionally fixed in ETH after deployment. The deployment process computes the initial wei amount equivalent to USD 2 at that moment. The Safe may update it later. Do not add a runtime oracle dependency.
- Never route through WETH unless an explicit unwrap step is part of the reviewed adapter. Preferred output is native ETH in one swap path.
- The keeper only triggers the contract. It must not custody Development WLD or have authority to redirect the ETH recipient.
- Keep the 12.5% allocation's ledger separate: the Development treasury grants GasReserve a finite WLD allowance for the approved gas budget. Each refill pulls only the exact WLD amount needed, bounded by per-refill and daily caps. Never grant an unlimited allowance or sweep the entire development balance.
- The operator must retain enough ETH to pay for its own keeper-trigger transaction. If it reaches zero, an independent funded keeper/relayer is required; a contract cannot wake itself up.
- No Mainnet contract deployment, approvals, swaps, or transfers are authorized by this specification.

## Required verification before Mainnet activation

1. Unit tests: below-threshold trigger, above-threshold no-op, stale/zero oracle rejection, adapter exact WLD spend, WETH unwrap/native ETH return, unauthorized adapter caller, expired deadline, adapter revert, slippage failure, insufficient WLD, per-refill cap, daily cap, cooldown, pause/unpause, reentrancy, and unauthorized configuration.
2. Fork tests against World Chain Mainnet: verify the exact pool/router/adapter addresses, WLD token, native-ETH output semantics, quote and swap behavior, actual gas cost, and operator receipt.
3. Accounting tests: only the Development gas budget is spendable; prize, creator, and liquidity allocations are unreachable.
4. Operational tests: keeper outage, operator low balance, oracle outage, failed swap, and depleted Development gas budget all fail closed and alert without draining other funds.
5. Deploy the adapter and GasReserve only after addresses and oracle are verified from authoritative deployments and Safe approves the configuration.

## Status

Implemented in the feature branch:
- GasReserve core is being revised to use a fixed ETH-denominated minimum initialized to the USD 2 equivalent at deployment, Safe ownership, automatic exact-shortfall WLD pulls from the fixed Development treasury, exact WLD spend accounting, minimum ETH output sufficient to reach target, and operator-only native ETH forwarding.
- Safe-only emergency recovery while paused: unused WLD can return only to Development treasury; retained native ETH can go only to the fixed operator.
- Keeper monitor that checks the Development treasury's WLD balance and finite allowance before quoting a refill.
- Witnet is not part of the approved design and must be removed from the contract, keeper, tests, deployment configuration and documentation.
- Uniswap V3 adapter for WLD → WETH → native ETH using the official World Chain SwapRouter02 and WETH9 unwrap.
- Local mocks and unit tests for both contracts.

Still required before activation:
- Run and pass full CI after these changes.
- World Chain Mainnet fork verification of Factory.getPool, the candidate pool, exact fee tier, router swap, WETH unwrap and native ETH receipt.
- Deploy the keeper script as a scheduled service (for example, once per minute), provide its environment variables securely, and fund its separate keeper EOA with a small native-ETH operating balance. The keeper is distinct from the operator and Safe owner so the refill can still run if the operator reaches zero.
- Add deployment scripts/Safe transaction builder wiring and operational runbook, including one-time Safe configuration of the adapter's GasReserve address.
- Review and test all limits, slippage bounds, reentrancy, emergency behavior and gas costs.

This is not deployed or active. No Mainnet deployment, approvals, swaps, transfers, or Safe operations have been performed.


## Oracle configuration

Set the GasReserve oracle address to the World Chain Witnet Price Router above. The contract reads `valueFor(ETH_USD_FEED_ID)` and expects a 6-decimal ETH/USD price. It accepts Witnet statuses `200`, `400` or `404` only while the last valid price timestamp is within 26 hours; it rejects zero/negative prices, future timestamps, stale data and unknown status codes. The feed's published heartbeat is 24 hours with a 3.5% deviation trigger; this is why the contract does not use a 1-hour stale cutoff.

## Keeper service configuration

Run from the `contracts/` directory with Node.js 22+:

- Local unit tests: `npm test`.
- Opt-in live World Chain fork integration test: `npm run test:gas-reserve-worldchain-fork`. It checks Factory.getPool against the candidate WLD/WETH 0.30% pool, uses an impersonated treasury account with a finite allowance to let GasReserve pull WLD automatically from Development, executes WLD → WETH → native ETH, and verifies the operator reaches the configured fixed-ETH test target. It does not send transactions to Mainnet.
- Safe transaction preparation: `npm run prepare:gas-reserve-safe-batches`. It outputs an importable Safe batch for one-time adapter binding and a separate finite WLD allowance approval for the Development treasury. It does not sign or broadcast transactions.

```bash
npm run keeper:gas-reserve
```

Required keeper secret/environment values:
- `GAS_RESERVE_ADDRESS`: deployed GasReserve address.
- `GAS_RESERVE_KEEPER_PRIVATE_KEY`: private key for the dedicated keeper EOA; store only in the hosting provider's secret manager.
- `WORLDCHAIN_RPC_URL`: World Chain Mainnet RPC.

Optional:
- `WORLDCHAIN_UNISWAP_V3_QUOTER`: defaults to the official World Chain QuoterV2.
- `GAS_RESERVE_ALERT_WEBHOOK`: webhook for operational alerts.

Before activation, the Development treasury owner must approve a finite WLD allowance to GasReserve through the Safe/treasury's normal signing flow. Set that allowance to the approved gas budget; the contract's daily and per-refill limits remain additional on-chain caps. Schedule the keeper at a short interval (recommended: once per minute). The separate keeper wallet must be funded with a small native-ETH operating balance to pay transaction gas; this funding is not taken from prize, creator, liquidity or Development WLD allocations. Do not reuse the operator's private key or the Safe owner's private key.


### Safe setup batch preparation

Set the following environment values before running `npm run prepare:gas-reserve-safe-batches`:

- `ADMIN_SAFE_ADDRESS`: the administrative Safe that owns the adapter.
- `GAS_RESERVE_ADDRESS`: deployed GasReserve contract.
- `GAS_RESERVE_ADAPTER_ADDRESS`: deployed Uniswap adapter.
- `DEVELOPMENT_TREASURY_ADDRESS`: `0x25c587dD6a9bF67711f8Aa79Fcd5B7690C39F73b`.
- `WLD_TOKEN_ADDRESS`: official World Chain WLD token.
- `GAS_RESERVE_WLD_ALLOWANCE`: finite approved WLD amount in human-readable WLD units (18 decimals).
- Optional `DEVELOPMENT_TREASURY_SAFE_ADDRESS`: set when the Development treasury itself is a Safe, to generate its own importable Safe batch.

The generated JSON only prepares transactions. The administrative Safe must sign the adapter binding. The Development treasury owner must separately sign the finite WLD allowance approval. Review both before signing; nothing is submitted automatically.


## Confirmed wallet roles

See [`docs/WALLET_REGISTRY.md`](../docs/WALLET_REGISTRY.md) for the full confirmed registry. In particular, the Development treasury is `0x25c587dD6a9bF67711f8Aa79Fcd5B7690C39F73b`, the Creator treasury is `0xf22CdB442E02d6131dEF099fa8f0DA59fEd62564`, the sole administrative Safe is `0x9980305c44450fC469b307640F6861eCE6Ec2cA2`, its signer EOA is `0xB893c1812872C9fAae545c58212b26b5929B96f8`, and the Operator EOA is `0x289Eb5E14F2679c1824E2FcE51Ebee6f033f4e6f`.
