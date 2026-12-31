# Railway production layout — WORLD COLONIES

This file is the deployment checklist for the production hosting project. It does not create Railway resources, deploy contracts, or activate wallet automation.

## Project topology

Use one Railway project and one production environment with these separate services:

1. `Postgres`: Railway-managed PostgreSQL. Keep it private; do not expose a public database endpoint unless a temporary administrative task requires it.
2. `ranking-indexer`: persistent Node web service running the ranking HTTP API and live event indexer.
3. `gas-reserve-keeper`: short-lived Cron Job that runs the one-shot Keeper monitor every five minutes.
4. `merkle-finalizer`: short-lived Cron Job for the season finalizer. Start disabled until a deployed SeasonManager, finalizer wallet, on-chain permission and gas budget have been verified.

The static Mini App frontend can remain separately hosted. The indexer is the public HTTP API consumed by the frontend; PostgreSQL, Keeper and finalizer must not be public web services.

## Common source/build configuration

Connect the public GitHub repository to each application service. Use the same reviewed production branch/commit for all services. Set the root directory to `/contracts`, build with:

```sh
npm ci --include=optional --no-audit --no-fund
```

Use Node.js 22 or newer. Do not commit any production secrets or `.env` files.

## Service 1 — PostgreSQL

Provision Railway PostgreSQL in the same project/environment. Use its private `DATABASE_URL` reference for the indexer. Keep automated backups enabled where available and verify restore capability before opening the season. Do not run multiple indexer replicas against the same season: scan leasing is not implemented.

## Service 2 — ranking-indexer

- Start command: `npm run start:indexer`
- Health check: `/health`
- Variables:
  - `NODE_ENV=production`
  - `RPC_URL`: dedicated World Chain Mainnet read RPC
  - `SEASON_MANAGER_ADDRESS`: deployed SeasonManager
  - `DEPLOYMENT_BLOCK`: actual deployment block (not zero unless deployment began at genesis)
  - `DATABASE_URL`: Railway private reference to Postgres `DATABASE_URL`
  - `DATABASE_SSL=require`
  - `INDEXER_CONFIRMATIONS=6`
  - `RANKING_CACHE_TTL_MS=15000`
  - `ALLOWED_ORIGIN`: exact Mini App origin, never wildcard in production
  - `PORT`: supplied by Railway
- After deployment, verify `/health` returns the correct chain ID and `database: "connected"`, then verify `/api/seasons/<seasonId>/ranking` against a known on-chain state.
- Set the resulting public API URL as the DApp's `rankingApiUrl` only after those checks pass.

## Service 3 — gas-reserve-keeper

- Start command: `npm run keeper:gas-reserve`
- Cron schedule: `*/5 * * * *` (UTC; Railway minimum interval is five minutes).
- Required secret variables:
  - `GAS_RESERVE_ADDRESS`: deployed GasReserve address
  - `GAS_RESERVE_KEEPER_PRIVATE_KEY`: dedicated Keeper EOA key only
  - `WORLDCHAIN_RPC_URL`: World Chain Mainnet RPC
- Optional variables:
  - `WORLDCHAIN_UNISWAP_V3_QUOTER`
  - `GAS_RESERVE_QUOTE_BUFFER_BPS=100`
  - `GAS_RESERVE_ALERT_WEBHOOK` (secret)
- This service must run once, complete, close its RPC connection and exit. Railway skips a scheduled run if the previous run is still active.
- Keep the Cron Job disabled until the adapter and GasReserve are deployed, the Safe configuration is verified, and the Development treasury has approved a finite WLD allowance within the on-chain caps. First run manually and inspect its logs before enabling the schedule.
- The Keeper is not the Operator, Safe signer, Development treasury or Creator treasury. Never upload any other wallet's private key.

## Service 4 — merkle-finalizer

- Start command: `npm run finalize:merkle-season -- --network worldchain`
- Suggested schedule after launch: `*/15 * * * *` (UTC), subject to verifying each run completes before the next.
- Required secret variables:
  - `DEPLOYER_PRIVATE_KEY`: dedicated finalizer EOA key, never the Keeper key or Safe signer key
  - `WORLDCHAIN_RPC_URL`
- Required variables:
  - `SEASON_MANAGER_ADDRESS`
  - `DEPLOYMENT_BLOCK` or season-specific `DEPLOYMENT_BLOCK_<seasonId>`
  - `MAX_TX_GAS`: reviewed positive decimal integer
  - `INDEXER_CONFIRMATIONS=6`
- Optional `SEASON_ID` to restrict processing to one season.
- Do not enable this Cron Job until the contracts are deployed, the finalizer address has been granted its limited per-season permission by the Safe, and the EOA has a reviewed **native ETH** gas budget (World Chain gas is paid in ETH, not WLD). The script may submit production-finalization and Merkle-root-publication transactions after a season ends. It does not launch prize claims; the administrator retains the separate review and finality decision.

## Activation order

1. Merge and validate the code before paying for hosting.
2. Activate Railway Hobby and create the project/environment.
3. Provision PostgreSQL; configure and deploy the indexer; verify database-backed health and ranking API.
4. Set `rankingApiUrl` in the DApp and verify the live API from the production frontend.
5. Deploy and configure GasReserve on-chain separately; set Keeper secrets in Railway; run one monitored manual check; only then enable the five-minute Cron Job.
6. Deploy the season contracts and configure the dedicated Merkle finalizer wallet/permission; run a controlled dry review before enabling its schedule.
7. Verify logs, cron exit statuses, database persistence after restart, and recovery from an interrupted scan.

## Security and billing

- All secrets belong in Railway's encrypted service variables, never GitHub source, public repository files, logs, or chat.
- Use private service networking for PostgreSQL. Only the ranking API needs public ingress.
- Keep one indexer replica until a database-backed distributed lock/lease is implemented and tested.
- Cron jobs should exit promptly. A long-running or stuck job causes later scheduled executions to be skipped.
- Monitor Railway usage before adding replicas or increasing job frequency. Hobby is usage-based; this layout does not guarantee a fixed monthly total.
- This repository setup does not create services or incur hosting charges. No deployment, on-chain transaction, approval, swap, or season launch is performed by this runbook.

## Official Railway behavior

Railway Cron Jobs run in UTC, require at least five minutes between executions, and skip a run when the previous execution has not exited. See the Railway Cron Jobs documentation: https://docs.railway.com/cron-jobs
