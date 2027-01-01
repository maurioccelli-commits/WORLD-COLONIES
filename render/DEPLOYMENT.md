# Render deployment — WORLD COLONIES

This deployment definition is prepared for Render. It does not provision resources by itself.

## Included resources

- `world-colonies-ranking-indexer`: Node.js web service, Ohio, 0.5 CPU / 512 MB, paid persistent compute, health check at `/health`.
- `world-colonies-postgres`: managed PostgreSQL in Ohio, private-only network access, 1 GB disk.
- The indexer receives the database connection through Render's internal database reference.

The Blueprint uses the smallest non-free web compute plan (`0.5c-512mb`) and smallest PostgreSQL compute plan (`0.1c-256mb`). Confirm the exact current charge, included disk and any billing minimum in Render's plan review before approving the first sync.

## Required values at first provisioning

Set these securely in Render; never commit them to Git:

- `RPC_URL`: dedicated World Chain Mainnet read RPC.
- `SEASON_MANAGER_ADDRESS`: verified deployed Mainnet SeasonManager.
- `DEPLOYMENT_BLOCK`: exact deployment block for that contract.
- `ALLOWED_ORIGIN`: exact production Mini App origin (no wildcard).

Do not enter placeholder values. The indexer intentionally refuses to start in production with missing or invalid configuration, wrong chain ID, missing database, missing contract code, or wildcard CORS.

## Not provisioned yet

Keeper and Merkle finalizer Cron jobs are deliberately excluded. They can submit on-chain transactions. Add them only after GasReserve and SeasonManager deployments, Safe permissions, dedicated EOA keys, finite allowances, and native-ETH gas budgets are verified. Never reuse the Keeper key as the finalizer key or the Safe signer key.

## Safe rollout sequence

1. Review and merge this configuration.
2. Create a Render Blueprint using `render/production.yaml` and inspect its plan; do not approve until resource names, region, plans, disk and monthly estimate are confirmed.
3. Provision PostgreSQL and indexer only after explicit cost approval.
4. Set verified Mainnet values through Render's secure configuration.
5. Deploy manually, then verify `/health` reports chain ID `480` and database `connected`.
6. Verify ranking API against known on-chain state before configuring the frontend API URL.
7. Configure Cron jobs later as a separate reviewed change.

The existing root `render.yaml` for the static frontend is intentionally left unchanged.

No Mainnet contracts are deployed, no wallet transactions are sent, and no season is started by this hosting configuration.
