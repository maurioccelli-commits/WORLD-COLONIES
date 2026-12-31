# Ranking indexer PostgreSQL persistence

The HTTP ranking indexer persists its live eligibility-candidate index and scan cursor in PostgreSQL. Production mode refuses to start without `DATABASE_URL`; the in-memory fallback is for local development only.

## Runtime configuration

Required:
- `RPC_URL`: read-only World Chain Mainnet RPC endpoint.
- `SEASON_MANAGER_ADDRESS`: deployed SeasonManager address.
- `DATABASE_URL`: Railway PostgreSQL private connection string.
- `DEPLOYMENT_BLOCK`: first block to scan, or `DEPLOYMENT_BLOCK_<seasonId>` for a season-specific start block.

Optional:
- `DATABASE_SSL=require` (default).
- `INDEXER_CONFIRMATIONS=6`.
- `RANKING_CACHE_TTL_MS=15000`.
- `ALLOWED_ORIGIN`: exact production Mini App origin; do not leave wildcard CORS in production.
- `PORT`: supplied by Railway.

The process creates its two tables on startup. No manual schema migration is required. Tables are scoped by chain ID, SeasonManager address and season ID.

## Railway production service

Create one Railway project with a persistent PostgreSQL service and separate application services. For the indexer:
- Source: this repository; root directory: `/contracts`.
- Runtime: Node.js 22 or newer.
- Build command: `npm ci --include=optional --no-audit --no-fund`.
- Start command: `npm run start:indexer`.
- Health check path: `/health`.
- Set `DATABASE_URL` using Railway's private reference to the PostgreSQL service's `DATABASE_URL`; do not paste a public connection string into Git.
- Set `RPC_URL`, `SEASON_MANAGER_ADDRESS`, `DEPLOYMENT_BLOCK`, `DATABASE_SSL=require`, `INDEXER_CONFIRMATIONS=6`, and the exact `ALLOWED_ORIGIN` as service variables.

The `/health` endpoint checks both the RPC network and PostgreSQL. It returns `database: "connected"` only after a successful database query. Production startup fails closed if PostgreSQL is absent or unreachable. Do not run multiple indexer replicas for the same chain/SeasonManager/season: distributed scan leasing is not implemented.

## Persistence and recovery

- Each completed RPC log chunk writes discovered accounts and advances the cursor in one PostgreSQL transaction.
- A crash before commit causes the same chunk to be scanned again; candidate inserts are idempotent.
- Restart resumes from the persisted cursor.
- The last processed block hash is checked before resuming. A mismatch rewinds the cursor by twice the configured confirmation depth.
- Merkle snapshot reconstruction remains a full historical scan and verifies the rebuilt root against the on-chain root. PostgreSQL is an index/cache, not the source of truth.

Run `npm run test:indexer` for unit tests. The opt-in integration test uses `TEST_DATABASE_URL`; Contracts CI provisions an ephemeral PostgreSQL 16 instance and runs it. This CI database is not a production database.

Only one indexer instance should be used per chain/SeasonManager/season until distributed scan leasing is added. PostgreSQL stores candidate addresses and scan metadata, not balances, prizes, private keys or wallet secrets.
