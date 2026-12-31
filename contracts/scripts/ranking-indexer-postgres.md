# Ranking indexer PostgreSQL persistence

The HTTP ranking indexer can persist its live eligibility-candidate index and scan cursor in PostgreSQL. Set `DATABASE_URL` to enable it; without that variable the process deliberately falls back to its in-memory development mode.

## Runtime configuration

Required:
- `RPC_URL`: read-only RPC endpoint for the same chain as the deployed contracts.
- `SEASON_MANAGER_ADDRESS`: SeasonManager address on that chain.
- `DATABASE_URL`: PostgreSQL connection string.
- `DEPLOYMENT_BLOCK`: first block to scan, or use `DEPLOYMENT_BLOCK_<seasonId>` for a season-specific start block.

Optional:
- `DATABASE_SSL=require` (default) or `disable` for a trusted local database.
- `INDEXER_CONFIRMATIONS=6`.
- `RANKING_CACHE_TTL_MS=15000`.
- `ALLOWED_ORIGIN` and `PORT`.

The process creates its two small tables on startup. No manual schema migration is required. The tables are scoped by chain ID, SeasonManager address and season ID, so testnets and production do not share candidate state.

## Run locally

From `contracts/`:

```sh
npm ci
DATABASE_URL='postgresql://…' RPC_URL='https://…' SEASON_MANAGER_ADDRESS='0x…' DEPLOYMENT_BLOCK=0 npm run start:indexer
```

The `/health` endpoint reports `database: "connected"` only after a database health check. If `DATABASE_URL` is configured but PostgreSQL cannot be reached, startup fails rather than silently switching to volatile memory. When `NODE_ENV=production`, startup also refuses to run without `DATABASE_URL`; in-memory mode is limited to local development.

## Render and Railway

Deploy the indexer as a separate Node web service with root directory `contracts`, build command `npm ci`, and start command `npm run start:indexer`. Add the variables above through the hosting provider's secret/environment-variable settings; never commit a real connection string or RPC credential.

A Render Free PostgreSQL instance is suitable only for temporary integration testing because its free lifetime is limited. Use a persistent paid database for production. For this project, keep Render for development/testing and move the production indexer/database to Railway only after the Hobby plan is activated. This change does not create, activate, upgrade, or deploy any hosting resource.

## Persistence and recovery behavior

- Each completed RPC log chunk writes discovered accounts and advances the cursor in one database transaction.
- A crash before commit causes the same chunk to be scanned again; candidate inserts are idempotent.
- On restart, scanning resumes from the persisted cursor rather than replaying from the deployment block.
- The last processed block hash is checked before resuming. A mismatch rewinds the cursor by twice the configured confirmation depth; stale candidate rows are harmless because ranking scores and land ownership are re-read from chain at the ranking snapshot.
- Final Merkle snapshot reconstruction remains a full historical scan and verifies the rebuilt root against the on-chain root. PostgreSQL persistence accelerates the live ranking path; it does not replace chain state as the source of truth.

Run `npm run test:indexer` for the unit suite. To exercise real persistence, set `TEST_DATABASE_URL` (and optionally `TEST_DATABASE_SSL=disable` for a trusted local database); the opt-in integration test verifies restart recovery, stale-write ordering, cursor rewind and the health check. The Contracts CI workflow starts an ephemeral PostgreSQL 16 service and runs this integration test against it; it does not use or activate Render or Railway resources.\n\nOnly one indexer instance should be used per chain/SeasonManager/season until distributed scan leasing is added. PostgreSQL stores candidate addresses and scan metadata, not balances, prizes, private keys or wallet secrets.
