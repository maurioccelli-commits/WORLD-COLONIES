# WORLD COLONIES Online Devnet

Isolated EVM chain for browser/mobile integration and automated gameplay tests.

- Fixed Chain ID 31338; fake ETH gas, unrestricted Mock WLD and seasonal CLY.
- Eight deterministic test bots. Bot 1 owns three parcels; the others own one.
- Fake-token land and avatar sales start only on this private-purpose test chain. The host explicitly clears `WLD_TOKEN_ADDRESS` before deployment so only a locally deployed MockWLD can be used.
- Simulation advances one game hour every 30 seconds.
- Structured JSON logs record deploys, transactions, receipts, gas, production, attacks and invariant checks.
- HTTP: /healthz, /api/status, /config.js; POST / is JSON-RPC. The public RPC accepts signed raw transactions, blocks unlocked-account signing and debug/time-control methods, and applies a per-IP request limit. Private test keys are redacted from application logs. The web UI exposes a **Saldo de prueba** button on fixed chain 31338; it grants 100 fake ETH for gas and 1,000 Mock WLD, with a 30-minute per-wallet cooldown.

All mnemonic keys and assets are public test credentials with no value. Never reuse them on any public network. This is not World Chain, Sepolia or Mainnet.

Initial Render free deployment is ephemeral: a restart/redeploy resets chain state, contracts, bot wallets and activity, but the Chain ID remains fixed at 31338. Wallets may retain a stale transaction nonce after a reset; refresh/reconnect the wallet and, if needed, clear the pending transaction queue or use a fresh test wallet. Logs stream to Render and the latest 500 entries are kept in memory. Persistent chain state and always-on uptime require paid compute and a persistent disk; this setup does not provision paid resources.

## Organización del servidor

El punto de entrada es `server.js`. El código se separa en `src/main.js`, `src/app.js`, `src/chain/runtime.js`, `src/routes/`, `src/config.js`, `src/logger.js` y `src/shared/`. Las rutas HTTP no inician procesos de blockchain; el runtime administra Hardhat y los bots. Para ejecutar localmente desde esta carpeta: `npm start`. Las pruebas pequeñas de configuración y logging se ejecutan con `npm test`.

El servidor Devnet sigue siendo exclusivamente infraestructura de pruebas. No es el backend productivo ni la autoridad de los activos de jugadores.
