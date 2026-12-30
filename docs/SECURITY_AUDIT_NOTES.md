# Security audit notes — PR #6

**Scope:** `architecture/modular-foundation`, intended base `devnet-online`. This is an engineering review and regression-hardening record, not an independent security certification.

## Final CI result for the reviewed code head

- Commit: `544c5f52fc9a23e37bc9ca96cc2d46a643a8ab68`.
- Run: https://github.com/maurioccelli-commits/WORLD-COLONIES/actions/runs/51715400653 — both `hardhat` and `ranking-stress` jobs completed successfully.
- 50 Solidity files compiled; 132 Hardhat tests passed.
- 16 web scripts validated; 12 web/admin-health tests, 2 Safe Transaction Builder tests and 6 Sepolia/keeper wiring tests passed.
- 10 isolated Devnet tests passed, including the real local-chain smoke test; Devnet `npm audit` reported zero vulnerabilities.
- Ranking stress processed 18,050 participants in Hardhat local.
- Documentation-only commits followed this code commit; no contract, frontend or Devnet code changed after the tested head.

## Checks performed

- Solidity compilation and Hardhat unit tests.
- Frontend script ordering, ABI declarations, combat-phase gating, parcel-defense calculations and administrative health probes.
- Deployment scripts, Safe Transaction Builder generation, Sepolia verification wiring and season-finalizer preflight.
- Devnet HTTP/RPC boundaries, faucet throttling, logging redaction, isolated MockWLD deployment and smoke tests.
- Dependency audit for the contracts toolchain and isolated Devnet runtime.
- Pull-request diff scan for common private-key, mnemonic, cloud-key and API-token patterns. No high-confidence secret pattern was found in the changed-file patch.

## Fixes applied during this review

- Privileged SeasonToken modules must be deployed contracts; externally owned accounts are rejected. The ranking engine must identify the same season, manager and season token.
- Administrative actions in AdminAssetController, MerklePrizeVault, both sales and LandProgression now fail closed unless their Ownable owner matches SeasonManager.owner(). During a migration, transfer the dependent Ownable contracts first and SeasonManager last; SeasonEventEngine follows manager ownership dynamically.
- Future-season progression linkage is locked at the exact season start.
- Production arithmetic is bounded against the maximum supported 10x multiplier and season duration; event-engine weighted seconds above that bound are rejected. A worst-case benchmark showed that asking one transaction to finalize 100 unique parcels with 32 X2 windows and a large ranking tie can run out of gas. The contract still accepts batches up to 100, but the keeper now defaults to 25 IDs per transaction (configurable from 1 to 100); the regression test finalizes all 100 parcels in four bounded batches.
- Prize and sale percentage calculations use full-precision `Math.mulDiv`.
- Initial deployment now deploys and links `SeasonEventEngine`; the Sepolia workflow passes every address required by its read-only verifier.
- Future-season setup checks the existing controller, avatar NFT, land NFT and player registry links and refuses duplicate production/ranking/prize configuration.
- Season finalization verifies module identity and requires the matching 30-position prize schedule before sending transactions.
- Devnet explicitly clears `WLD_TOKEN_ADDRESS`, blocks unlocked transaction and typed-data signing RPC methods, applies IP throttles and recursively redacts secret-shaped log fields.
- Regression tests cover these boundaries.

## Dependency residual — no upstream patch available

The contracts toolchain's `npm audit` reports a **low-severity** advisory for the transitive `elliptic` dependency (GHSA-848j-6mx2-7j84 / CVE-2025-14505), reached through the Hardhat 2 / ethers-v5 compatibility dependency tree. The advisory affects `elliptic` versions through 6.6.1 and currently lists no patched release:

- https://github.com/advisories/GHSA-848j-6mx2-7j84

The CI threshold is `high`, so this low-severity advisory does not fail CI. The isolated Devnet dependency audit reports zero vulnerabilities. The vulnerable package is in the contracts development/deployment toolchain, not the browser bundle or isolated Devnet runtime. Do not run `npm audit fix --force` as a blind fix: npm proposes a breaking Hardhat 3 upgrade. Until upstream publishes a fix, use only a dedicated, low-value Sepolia deployer key in CI; never use a Mainnet treasury or owner key with this toolchain.

## Operational checks not performed

These require external access or real network actions and are deliberately not represented as passed:

1. Importing and executing the generated Safe batches in the real Safe interface.
2. Deploying the full stack to World Chain Sepolia and executing the read-only integration verifier against those deployed addresses. The workflow can deploy contracts and consume test gas, so it was not triggered as part of this review.
3. End-to-end browser testing with real wallet extensions and Safe App signing.
4. Independent third-party Solidity audit and formal verification.
5. GitHub Secret Scanning alert status and branch-protection settings. The available GitHub integration did not grant access to those protected endpoints; the changed-file patch scan is not a substitute.
6. Production keeper activation, monitoring and alert delivery. The keeper remains gated by explicit secrets/variables and only runs from `main`.
7. A scripted, resumable admin-owner migration helper. The contracts now fail closed on partial migration, but the owner must transfer each Ownable contract and verify it before transferring SeasonManager last.
8. A gas benchmark on World Chain Sepolia for the worst-case production/ranking batches. The current 25-ID keeper default is conservative based on Hardhat local testing, not a network gas guarantee.

## Explicit design behavior

- If a season closes with zero eligible participants, no prize is assigned; the pool remains accounted in MerklePrizeVault. This matches `docs/PRIZE_POOL_AND_RANKING.md`. Any rollover or refund policy would require a separate product decision.
- The scheduled keeper is disabled until its confirmation secret and required Sepolia variables are configured. Its workflow only acts from `main`.
- No deployment, on-chain transaction, merge or production activation was performed during this review.
