# Runbook de despliegue — WORLD COLONIES

Este runbook separa el despliegue de prueba ya existente de cualquier despliegue futuro. Ningún paso de Mainnet se ejecuta sin autorización explícita.

## 1. Estado actual

- PR #26, rama `optimization/atomic-sales-merkle-ranking`, permanece en draft.
- World Chain Sepolia (chain ID 4801) tiene un despliegue de prueba técnico anterior con MockWLD y ventas detenidas.
- Esta candidata no modifica Sepolia y no ha enviado transacciones.
- No hay despliegue Mainnet ni pool Uniswap financiado.
- No fusionar el PR hasta que la CI del último commit sea verde, MiniKit esté validado y los parámetros económicos estén confirmados.

## 2. Preflight obligatorio

1. Confirmar que la rama y el commit que se van a desplegar son los aprobados.
2. Revisar PR, estado de CI, pruebas Solidity y diferencias de contratos.
3. Confirmar chain ID, RPC, WLD oficial, direcciones de tesorerías y saldo de gas.
4. Confirmar el owner/administrador de temporada y si la operación se hará mediante Safe.
5. Confirmar duración de temporada y que la temporada anterior esté liquidada y finalizada.
6. Confirmar precio de parcela, precio de avatar, precio de escudo y precio de potenciador.
7. Confirmar direcciones de `DevelopmentTreasury`, `CreatorTreasury`, `MerklePrizeVault` y gestor de liquidez.
8. No continuar si una dirección de tesorería no está verificada o si el destino de liquidez no puede recibir y administrar los fondos.

## 3. Parámetros de despliegue

Los scripts aceptan parámetros de entorno. `deploy.js` bloquea World Chain Mainnet si faltan precios provisionales o el reparto de consumibles; los defaults solo se permiten en redes de prueba. `deploy-season-modules.js` está limitado a World Chain Sepolia:

| Variable | Default | Estado |
|---|---:|---|
| `LAND_PRICE_WLD` | 10 en testnet | Provisional; Mainnet exige valor explícito |
| `COMBAT_AVATAR_PRICE_WLD` | 2.5 en testnet | Provisional; Mainnet exige valor explícito |
| `SHIELD_PRICE_WLD` | 0.05 | Precio de escudo |
| `ATTACK_BOOST_PRICE_WLD` | 0.15 en testnet | Provisional; Mainnet exige valor explícito |
| `CONSUMABLE_PRIZE_BPS` | 7250 en testnet | Reparto no aprobado; Mainnet exige valor explícito |
| `CONSUMABLE_DEVELOPMENT_BPS` | 1250 en testnet | Reparto no aprobado; Mainnet exige valor explícito |
| `CONSUMABLE_CREATOR_BPS` | 1000 en testnet | Reparto no aprobado; Mainnet exige valor explícito |
| `CONSUMABLE_LIQUIDITY_BPS` | 500 en testnet | Reparto no aprobado; Mainnet exige valor explícito |
| `LIQUIDITY_TREASURY_ADDRESS` | vacío | No apuntar a un router/EOA sin gestor probado |
| `DEVELOPMENT_TREASURY_ADDRESS` | requerido | Dirección verificada |
| `CREATOR_TREASURY_ADDRESS` | requerido | Dirección verificada |

Los precios de escudo y potenciador y el reparto de consumibles quedan inmutables en cada `CombatConsumables` desplegado. Los cuatro BPS deben sumar exactamente 10.000. Para cambiar un precio o el reparto se debe desplegar una nueva temporada; no hay setters post-despliegue. `CombatAvatarSale` también recibe su precio como parámetro inmutable. Mainnet exige `LAND_PRICE_WLD`, `COMBAT_AVATAR_PRICE_WLD` y `ATTACK_BOOST_PRICE_WLD` explícitos.

## 4. Despliegue de una temporada nueva

El script completo es `contracts/scripts/deploy.js`; el despliegue modular es `contracts/scripts/deploy-season-modules.js`. Usar uno u otro según el estado real de la temporada; no ejecutar ambos sobre la misma temporada.

El despliegue debe crear y vincular:

1. `SeasonToken`, `SeasonalLandNFT`, `CombatAvatarNFT`.
2. `SeasonManager` y el estado de temporada.
3. `LandProgression` y `ProductionEngine`, vinculados mutuamente.
4. `SeasonEventEngine`, con calendario congelado antes del inicio.
5. `CombatEngine`.
6. `CombatConsumables`, con precios definidos en constructor.
7. `SeasonalLandSale` y `CombatAvatarSale`.
8. `MerklePrizeVault` y autorizaciones de depósitos.
9. `AdminAssetController`.
10. Módulos de temporada autorizados y propiedad/administración transferida a la autoridad aprobada.

El módulo `Consumables` corresponde al ID 9 de `SeasonManager`. Antes de iniciar la temporada, comprobar que:

- `CombatConsumables.seasonManager()` coincide con `CombatEngine.seasonManager()`.
- `CombatConsumables.combatEngine()` apunta al `CombatEngine` de esa temporada.
- Ambos contratos comparten `seasonId` y `landNFT`.
- `CombatEngine.consumables()` apunta a ese contrato.
- `MerklePrizeVault.authorizedSales(CombatConsumables)` es true.
- El módulo 9 está operativo y los precios on-chain coinciden con los aprobados.
- Las ventas de parcelas, avatares y consumibles están autorizadas en el vault.

## 5. Reparto y liquidez

Cada venta de parcela, avatar o consumible reparte:

- 72,5% pozo de premios.
- 12,5% desarrollo y operación.
- 10% creador.
- 5% liquidez.

El 5% WLD se acumula o se envía a la tesorería configurada. No hay un gestor que cree el pool Uniswap ni aporte automáticamente la contraparte CLY. No configurar una dirección de router o posición Uniswap como tesorería sin implementar y probar el gestor de liquidez. No usar fondos del pozo, desarrollo o creador para financiar CLY sin una decisión explícita.

## 6. Verificación posterior

- Leer chain ID y todas las direcciones desplegadas.
- Verificar roles, owners, módulos activos, pausas y autorizaciones de venta.
- Verificar `ProductionEngine.landProgression` y `LandProgression.productionEngine`.
- Verificar `CombatEngine.consumables`, `CombatConsumables.combatEngine` y ambos `SeasonManager`.
- Verificar precios, duraciones, límite diario de escudos y reparto de ventas.
- Ejecutar pruebas de compra agrupada, reclamo global, ataques, escudos, potenciadores, robos y claims Merkle en un entorno de prueba.
- Confirmar que la pausa de módulos no pausa transferencias ERC-20 ni swaps DEX.
- Confirmar que las ventas están detenidas hasta que la temporada y el pool estén listos.

## 7. World App / MiniKit

- El cliente de producción se ejecuta dentro de World App en World Chain Mainnet.
- La prueba MetaMask/Sepolia no sustituye la validación de MiniKit.
- Mantener `WC_WORLD_APP_BATCH_READY=false` hasta validar el flujo atómico de aprobación + compra agrupada en un dispositivo real.
- No habilitar compras agrupadas ni consumibles desde la interfaz antes de completar esa prueba.

## 8. Ranking y cierre

- El indexador externo debe reconstruir elegibilidad y `landCountOf` al bloque snapshot.
- `rankingApiUrl` debe estar configurado y el API probado antes de abrir temporada.
- `finalize-merkle-season.js` sigue siendo manual; el worker autónomo y la clave operativa limitada todavía no están implementados.
- El root requiere revisión operativa de 24 horas. La revisión no es un challenge on-chain.
- Claims requieren saldo elegible exacto, quema y pago atómicos. El plazo de 30 días corre desde el cierre de temporada.

## 9. Condiciones de no-go

No desplegar ni abrir ventas si ocurre cualquiera de estas condiciones:

- CI del último commit no está verde.
- No hay autorización explícita para el despliegue.
- Precio de parcela o potenciador sigue sin confirmar.
- Direcciones de WLD/tesorerías no están verificadas.
- No hay fuente de contraparte CLY ni gestor de liquidez probado.
- No hay validación MiniKit para operaciones agrupadas.
- Indexador/API no está disponible.
- No hay plan de administración de claves ni auditoría/revisión de seguridad.

No crear infraestructura paga ni modificar Sepolia/Mainnet sin autorización expresa.
