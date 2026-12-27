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
- `SeasonalLandNFT.purchasedLandCountOf(wallet)`

Only wallets with a purchased parcel and a positive eligible balance enter the ranking. Sorting is descending eligible balance, with ascending wallet address as the deterministic tie-breaker.

The prize allocator reproduces the approved 30-position schedule, cumulative-floor rounding, equal treatment of tied scores, cutoff ties, and redistribution of vacant positions. Ties at the 30th position are included in full.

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

1. Sales deposit WLD into `MerklePrizeVault`, tagged to the season.
2. The finalizer settles all remaining production in bounded batches.
3. The indexer reads the post-production snapshot and builds the final ranking and Merkle tree.
4. The season administrator publishes the root, snapshot block, winner count, and total allocation.
5. A 24-hour public review period begins. The root is not yet claimable and the season remains transfer-locked.
6. After the review period, `finalizeSeason` marks season finality. The next season can proceed and eligible tokens can transfer again.
7. Each winner claims independently with their proof. `prizeClaimed[seasonId][wallet]` prevents a second claim; accounting is reduced before WLD is transferred.

Claims do not compare the winner's current eligible balance to the snapshot score. Balances may legitimately change after season finality; the proof binds the historical score and snapshot block. Parcel ownership remains checked at claim time.

## Trust and verification boundary

The Merkle proof guarantees that the claimed wallet, snapshot score, rank, and amount are part of the published root. The contract does not recompute the entire ranking on-chain. Correctness of the root therefore depends on the deterministic indexer and the administrator publishing the independently reproducible result.

Before finalizing a root, an operator or reviewer should independently rebuild the snapshot from the same chain, deployment block, and snapshot block, and confirm that the root and total allocation match. The one-day review period is a review window, not an on-chain fraud-proof/challenge mechanism.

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

Set `rankingApiUrl` in `web/config.js` to the public base URL of this read-only service. The repository intentionally does not provision a paid hosting service automatically.

## Running the Merkle finalizer

From `contracts/`, with the administrator as the configured Hardhat signer:

```bash
SEASON_MANAGER_ADDRESS=0x... \
PRODUCTION_ENGINE_ADDRESS=0x... \
PRIZE_VAULT_ADDRESS=0x... \
SEASON_ID=1 \
DEPLOYMENT_BLOCK=123456 \
npm run finalize:merkle-season -- --network worldchainSepolia
```

Optional `MERKLE_RANKING_OUTPUT_PATH` selects where the full snapshot and proofs are written. The script settles production, publishes the root once, and only finalizes after the public review period has elapsed. Run it again after the review period to complete season finality.

The legacy `PrizeVault` and its finalizer remain available for the currently deployed Sepolia contracts. The new deployment script uses `MerklePrizeVault`; no Sepolia contract or configuration is modified by this refactor.
