# External eligibility ranking and Merkle prize claims

## Data source and snapshot

The season token remains the source of truth for eligible balances. The indexer does not write scores to contracts and does not accept player-submitted balances.

It discovers candidate wallets from the token's eligibility events:

- `EligibleMint`
- `EligibleMoved`
- `EligibilityConsumed`
- `CombatCostBurned`

After `ProductionEngine.productionFinalized()` and `SeasonToken.productionFinalized()` are both true, the indexer pins a block number and reads, at that exact block:

- `SeasonToken.eligibleBalanceOf(wallet)`
- `SeasonalLandNFT.landCountOf(wallet)`

Only wallets with at least one parcel and a positive eligible balance enter the ranking. Purchased or transferred CLY does not create eligibility; production claims and valid steals update the separate eligible ledger. Sorting is descending eligible balance, with ascending wallet address as the deterministic tie-breaker.

The approved 30-position schedule is: ranks 1–10 receive 20%, 15%, 10%, 8%, 7%, 6%, 5%, 4%, 3%, and 2%; ranks 11–20 receive 1.5% each; ranks 21–30 receive 0.5% each. Vacant rank shares are not redistributed. Only occupied rank positions are allocated; vacant shares and indivisible rounding residue remain in the prize vault for 30 days after season close, then are assigned to the administrator. The prize allocator uses cumulative-floor rounding, equal treatment of tied scores, and includes all wallets tied at the 30th position.

## Merkle format

Each leaf is:

`keccak256(abi.encode(seasonId, snapshotBlock, account, eligibleScore, rank, amount))`

Pairs are hashed in sorted order. The snapshot block is part of every leaf, so a proof cannot be reused for a different snapshot.

The indexer emits a JSON snapshot with the root, winner allocations, and an individual proof for each winner. It also exposes:

- `GET /health`
- `GET /api/seasons/:seasonId/ranking`
- `GET /api/seasons/:seasonId/proof/:wallet`

The ranking endpoint serves the live top 30 before root publication and the final Merkle allocations after publication. It respects SeasonManager module 5 (external ranking): pausing that module pauses live/final ranking responses. The proof endpoint remains available for an already finalized root, while the vault independently enforces module 7 for claims.

## On-chain lifecycle

1. Parcel, avatar and combat-consumable sales deposit their prize share in WLD into `MerklePrizeVault`, tagged to the season. All three sale types use the approved split: 72.5% prize pool, 12.5% development/operation, 10% creator and 5% liquidity.
2. The finalizer settles all remaining production in bounded batches.
3. The indexer reads the post-production snapshot and builds the final ranking and Merkle tree.
4. The season administrator or a per-season authorized finalizer publishes the root, snapshot block, winner count, and total winner allocation. This allocation may be less than the full prize pool because vacant positions and indivisible rounding residue are retained in the vault. The owner can cancel an unfinalized root during review and publish a corrected root.
5. A 24-hour public review period begins. The root is not yet claimable and ordinary token transfers remain locked during this review.
6. After the review period, `finalizeSeason` marks season finality. The next season can proceed and ordinary token transfers become available.
7. Each winner claims independently with their proof. `prizeClaimed[seasonId][wallet]` prevents a second claim; accounting is reduced before WLD is transferred.

The winner must preserve the exact eligible balance recorded in the snapshot until claiming. `claimPrize` checks `eligibleBalanceOf(wallet) == eligibleScore`, then burns that complete eligible balance and transfers the WLD prize in the same atomic transaction. Selling, transferring or spending any eligible CLY before claiming reduces eligibility and makes that proof unclaimable. The player is not prevented from transferring tokens after finality; doing so voluntarily forfeits the corresponding prize eligibility. Parcel ownership is also checked at claim time.

## Trust and verification boundary

The Merkle proof guarantees that the claimed wallet, snapshot score, rank, and amount are part of the published root. The contract does not recompute the entire ranking on-chain. Correctness of the root therefore depends on the deterministic indexer and the administrator or per-season authorized finalizer publishing the independently reproducible result.

Before finalizing a root, an operator or reviewer should independently rebuild the snapshot from the same chain, deployment block, and snapshot block, and confirm that the root and total allocation match. The one-day review period is a review window, not an on-chain fraud-proof/challenge mechanism. The 30-day prize-claim window is measured from the season end timestamp; the later sweep assigns the full remaining prize-pool balance to the administrator, including unpaid winner allocations, vacant shares and rounding residue.

## Running the indexer

From `contracts/`:

```bash
npm ci --include=optional --no-audit --no-fund
RPC_URL=https://... \
SEASON_MANAGER_ADDRESS=0x... \
DEPLOYMENT_BLOCK=123456 \
npm run start:indexer
```

Required environment:

- `RPC_URL`: archive-capable RPC for the deployment chain.
- `SEASON_MANAGER_ADDRESS`: SeasonManager for this deployment.
- `DEPLOYMENT_BLOCK`: first block to scan for eligibility events.
- `PORT`: optional HTTP port (default 10000).
- `ALLOWED_ORIGIN`: optional browser origin allowed by CORS (default `*`).
- `RANKING_CACHE_TTL_MS`: optional in-memory cache duration (default 15000).
- `INDEXER_CONFIRMATIONS`: blocks held back from the live event cursor to reduce reorg exposure (default 6).

For multiple seasons with different deployment blocks, set `DEPLOYMENT_BLOCK_<seasonId>`.

Set `rankingApiUrl` in `web/config.js` to the public base URL of this read-only service. The repository intentionally does not provision a paid hosting service automatically. The CLY counterpart for liquidity is sourced from the project treasury; the AMM manager remains to be implemented.

## Running the Merkle finalizer

From `contracts/`, with either the administrator or a wallet granted the per-season finalizer role:

```bash
SEASON_MANAGER_ADDRESS=0x... \
PRODUCTION_ENGINE_ADDRESS=0x... \
PRIZE_VAULT_ADDRESS=0x... \
SEASON_ID=1 \
DEPLOYMENT_BLOCK=123456 \
npm run finalize:merkle-season -- --network worldchainSepolia
```

Optional `MERKLE_RANKING_OUTPUT_PATH` selects where the full snapshot and proofs are written. The script settles production, publishes the root, and only finalizes after the public review period has elapsed. If the review finds an error, the administrator can cancel the unfinalized root and publish a corrected one. Production finalization and vault finality are permissionless; root publication requires the owner or a wallet authorized for that season with `setAuthorizedFinalizer(seasonId, wallet, true)`. That role can only publish a root for the configured season; it cannot change module settings, sales, treasury destinations or withdraw funds. The owner can revoke it with `setAuthorizedFinalizer(seasonId, wallet, false)` and can cancel an unfinalized root with `cancelMerkleRoot(seasonId)`. Run the script again after the review period to complete season finality.

The GitHub Actions workflow `.github/workflows/merkle-season-finalizer.yml` is disabled by default. It starts no runner until the repository variable `ENABLE_MERKLE_FINALIZER` is explicitly set to `YES`. Enabling it requires `MERKLE_FINALIZER_NETWORK`, `SEASON_MANAGER_ADDRESS`, `DEPLOYMENT_BLOCK` (and optional `SEASON_ID`), RPC secret and `MERKLE_FINALIZER_PRIVATE_KEY`; the key must be authorized for that season and funded with native gas. No secrets, variables, role grants or transactions are configured by this change.

The script reads each season’s ProductionEngine and MerklePrizeVault addresses from SeasonManager; with no `SEASON_ID`, it scans all configured seasons. Set `SEASON_ID=1` to process only one season. Use `DEPLOYMENT_BLOCK_<seasonId>` to override the shared deployment block for a season.

The legacy `PrizeVault` source in this branch now follows the same fixed-position rule and 30-day sweep, but already deployed Sepolia bytecode is unchanged. Its legacy finalizer remains available for the existing Sepolia deployment. New deployments use `MerklePrizeVault`; no Sepolia contract or configuration is modified by this refactor.
