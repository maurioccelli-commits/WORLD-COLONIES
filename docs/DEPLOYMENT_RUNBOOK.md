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
6. Aplicar el precio de parcela ya confirmado de 1 WLD y verificar los precios aprobados de avatar, escudo y potenciador.
7. Confirmar direcciones de `DevelopmentTreasury`, `CreatorTreasury`, `MerklePrizeVault` y gestor de liquidez.
8. No continuar si una dirección de tesorería no está verificada o si el destino de liquidez no puede recibir y administrar los fondos.

## 3. Parámetros de despliegue

Los scripts aceptan parámetros de entorno. `deploy.js` exige configurar explícitamente en World Chain Mainnet los precios aprobados y el reparto fijo de consumibles; los defaults solo se permiten en redes de prueba. Los precios se guardan por temporada y pueden ajustarse antes del inicio; quedan congelados al comenzar. `deploy-season-modules.js` está limitado a World Chain Sepolia:

| Variable | Default | Estado |
|---|---:|---|
| `LAND_PRICE_WLD` | 1 en testnet | Precio aprobado; Mainnet exige valor explícito |
| `COMBAT_AVATAR_PRICE_WLD` | 2.5 en testnet | Precio inicial de referencia; configurable antes del inicio de la temporada |
| `SHIELD_PRICE_WLD` | 0.05 | Precio inicial por temporada; configurable antes del inicio |
| `ATTACK_BOOST_PRICE_WLD` | 0.05 | Precio inicial por temporada; configurable antes del inicio |
| `CONSUMABLE_PRIZE_BPS` | 7250 | Reparto fijo aprobado |
| `CONSUMABLE_DEVELOPMENT_BPS` | 1250 | Reparto fijo aprobado |
| `CONSUMABLE_CREATOR_BPS` | 1000 | Reparto fijo aprobado |
| `CONSUMABLE_LIQUIDITY_BPS` | 500 | Reparto fijo aprobado |
| `LIQUIDITY_TREASURY_ADDRESS` | vacío | No apuntar a un router/EOA sin gestor probado |
| `DEVELOPMENT_TREASURY_ADDRESS` | requerido | Dirección verificada |
| `CREATOR_TREASURY_ADDRESS` | requerido | Dirección verificada |

Los precios de parcelas, avatares, escudos y potenciadores se configuran por temporada en `SeasonManager` antes del inicio y quedan congelados al comenzar. El reparto de parcelas, avatares y consumibles es fijo: 72,5/12,5/10/5. `CombatConsumables` y los scripts rechazan cualquier reparto alternativo. Mainnet exige que el despliegue proporcione explícitamente los precios económicos aprobados.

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

El reparto contractual de las ventas mantiene los porcentajes fijados en los contratos. Para la primera posición de liquidez, la fuente de WLD queda limitada exclusivamente al 5% acumulado de las ventas de parcelas; no se presupuestan aportes personales ni se presume que las ventas de avatares o consumibles financien esa posición.

- El 5% de WLD de parcelas se acumula y se transfiere al SeasonLiquidityManager en lotes cada 10 parcelas vendidas. Si una compra agrupada cruza varios umbrales, se realiza una sola transferencia agregada en esa transacción.
- Al finalizar la preventa de 3 días se procesa también el remanente, aunque no complete un lote de 10. Durante la temporada continúa la acumulación por lotes; el remanente final puede procesarse al cierre.
- La contraparte CLY procede de la tesorería del proyecto. El mint administrativo para esa tesorería es una ruta separada, previa al inicio y limitada a un destino fijo y a un cap explícito aún pendiente de aprobación; no crea elegibilidad ni ranking.
- Precio inicial aprobado: 0,00005 WLD por CLY (1 WLD = 20.000 CLY). Fee Uniswap v4: 0,30% (3000); tick spacing: 60.
- La inicialización del pool y la creación de la primera posición son atómicas. El contrato exige el precio Q64.96 exacto correspondiente al orden de tokens. El rango amplio de ticks usado en la simulación es -887220 a 887220, múltiplos de 60; no constituye una decisión de capital.
- El SeasonLiquidityManager no añade liquidez automáticamente al recibir WLD. El owner/Safe debe ejecutar explícitamente increaseLiquidity con ambos activos disponibles y parámetros revisados.
- No se han fijado el cap de CLY, el capital de la primera posición ni el tamaño efectivo de liquidez. Si no hay CLY suficiente tras la preventa, se puede cancelar irreversiblemente el pool no sembrado y recuperar los fondos no utilizados conforme al contrato.

La simulación local de fork de World Chain Mainnet ejercitó los contratos reales de Uniswap v4 con tokens mock temporales. No es un despliegue Mainnet ni acredita disponibilidad de fondos productivos.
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

- El indexador externo debe reconstruir `rankingScoreOf`, métricas A–D y `landCountOf` al bloque snapshot; publica hasta 100 posiciones y aplica la redistribución proporcional del pozo entre las posiciones ocupadas.
- `rankingApiUrl` debe estar configurado y el API probado antes de abrir temporada.
- `finalize-merkle-season.js` recorre todas las temporadas configuradas y obtiene los módulos desde SeasonManager; `SEASON_ID` es opcional para limitar la ejecución a una sola temporada. La ejecución productiva se alojará como Railway Cron Job y el workflow de GitHub Actions no será el ejecutor productivo.
- La wallet del worker debe ser separada y tener saldo suficiente de ETH nativo para el gas de World Chain (WLD es el token del juego, no el activo de gas). El administrador concede `setAuthorizedFinalizer(seasonId, wallet, true)` por temporada; ese permiso solo publica la raíz y puede revocarse con `false`. El administrador también puede cancelar una raíz no finalizada con `cancelMerkleRoot(seasonId)`.
- En Railway configurar el secreto `DEPLOYER_PRIVATE_KEY` (wallet dedicada del finalizador, nunca la Keeper ni la Safe), el RPC secreto `WORLDCHAIN_RPC_URL`, y las variables `SEASON_MANAGER_ADDRESS`, `DEPLOYMENT_BLOCK` y `MAX_TX_GAS`; `SEASON_ID` es opcional. Comando: `npm run finalize:merkle-season -- --network worldchain`. Cron inicial propuesto: `*/15 * * * *` UTC, solo después de validar permisos y presupuesto de gas. El script descubre ProductionEngine y MerklePrizeVault desde SeasonManager.
- El root requiere revisión operativa de 24 horas. La revisión no es un challenge on-chain.
- Claims verifican la puntuación y la posición de la hoja Merkle. El ganador debe tener una parcela comprada esa temporada y quemar exactamente tantos CLY como puntos de ranking para recibir WLD; la quema y el pago son atómicos. El plazo de reclamo es de 30 días desde la finalización.

## 9. Condiciones de no-go

No desplegar ni abrir ventas si ocurre cualquiera de estas condiciones:

- CI del último commit no está verde.
- No hay autorización explícita para el despliegue.
- Direcciones de WLD/tesorerías no están verificadas.
- La fuente CLY está definida en tesorería; falta implementar y probar el gestor de liquidez AMM.
- No hay validación MiniKit para operaciones agrupadas.
- Indexador/API no está disponible.
- No está configurada la wallet operativa separada, su permiso revocable por temporada ni el procedimiento interno de revisión de permisos/invariantes. No se contratará auditoría externa paga.

No crear infraestructura paga ni modificar Sepolia/Mainnet sin autorización expresa.
\n\n## Administrador Mainnet\n\nLa cuenta administrativa prevista es la Safe independiente `0x9980305c44450fC469b307640F6861eCE6Ec2cA2`, con umbral 1/1 y control por su EOA propietaria MetaMask. Configurar `ADMIN_OWNER_ADDRESS` con esa dirección y `ADMIN_OWNER_TYPE=safe`. Verificar bytecode, propietario, umbral y ausencia de módulos antes de cualquier despliegue. No usar la Smart Account personal World Money. La Safe todavía no es owner de contratos del juego mientras no exista un despliegue Mainnet autorizado.\n