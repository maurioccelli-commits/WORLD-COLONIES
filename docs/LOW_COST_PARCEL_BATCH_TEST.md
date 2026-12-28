# Low-cost parcel batch validation

This is a contract-level test fixture, not a production price change or a live World App test.

## Test price

The Hardhat fixture accepts a test-only land-price override and configures **0.001 WLD per parcel before the season start time** through SeasonManager.setSeasonPrices. The same on-chain configuration lock remains active: changing prices after the season starts correctly reverts. The configured value is confined to the fixture; production defaults and deployed contracts are unchanged.

## Batch matrix

The test submits six separate contract transactions for quantities:

- 1 parcel = 0.001 WLD
- 5 parcels = 0.005 WLD
- 10 parcels = 0.010 WLD
- 25 parcels = 0.025 WLD
- 50 parcels = 0.050 WLD
- 100 parcels = 0.100 WLD

The full local matrix totals 191 parcels and 0.191 WLD in mocked test tokens. It checks successful receipts, exact buyer debits, the number of minted NFTs, LandPurchased events, batch summaries, and prize-pool accounting.

## What this proves—and what it does not

It proves the contract's configurable season price and 1–100 parcel purchase path work together under the local Hardhat EVM without using real WLD.

It does **not** prove that World App accepts a 100-parcel MiniKit UserOperation. That still requires an actual World App session and a receipt from its Smart Account / EntryPoint flow. No such operation is sent by this test, and WC_WORLD_APP_BATCH_READY must remain false until that separate validation is completed.

The test price is not to be copied into a production season. Gas is also separate from parcel price; a low land price does not make a network transaction free.
