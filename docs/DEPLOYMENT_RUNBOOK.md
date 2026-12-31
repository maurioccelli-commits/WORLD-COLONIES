# Runbook de despliegue — WORLD COLONIES

Este runbook describe el camino de integración y despliegue en World Chain Mainnet. No se utiliza Sepolia como paso intermedio; ningún paso de Mainnet se ejecuta sin autorización explícita.

## 1. Estado actual

- PR #29, rama `mainnet-season-readiness`, contiene la candidata actual.
- Contracts CI, Devnet CI, World Colonies contracts y preview checks aprobaron el HEAD `548d96c3efc3fd6430ad62caaf479f477aa2687f`.
- Pasaron la simulación local Mainnet, el benchmark de 1.000 parcelas y los escenarios de 100 y 1.000 jugadores en EVM local. Los escenarios EVM no son cotizaciones de gas de World Chain.
- Esta candidata no ha enviado transacciones públicas. El despliegue Sepolia anterior es legado y no interviene en esta candidata. No hay despliegue Mainnet ni pool Uniswap financiado.
- La fusión de código es independiente de la autorización de despliegue. La integración real World App/MiniKit, el indexador/API y los parámetros económicos deben validarse antes de abrir ventas.

**No hay preflight ni despliegue en Sepolia en este procedimiento.** La aceptación de producto se realiza con World App/MiniKit y World Chain Mainnet, con ventas cerradas hasta completar las verificaciones.

## 2. Preflight obligatorio

1. Confirmar que la rama y el commit que se van a desplegar son los aprobados.
2. Revisar PR, estado de CI, pruebas Solidity y diferencias de contratos.
3. Confirmar chain ID, RPC, WLD oficial, direcciones de tesorerías y saldo de gas.
4. Confirmar el owner/administrador de temporada. Para World Chain Mainnet, el único owner aprobado es la World App Smart Account `0x308794581982374cf34d91494cb9f7fdd1e2c856`; configurar `ADMIN_OWNER_ADDRESS` exactamente con esa dirección y `ADMIN_OWNER_TYPE=smart-account`. El script rechaza cualquier otra dirección o tipo antes de desplegar y transferir ownership. No sustituirla por la EOA del deployer ni por la wallet MetaMask usada en pruebas.
5. Configurar por temporada la duración total, la duración de la preventa de parcelas y los precios de parcelas, avatares, escudos y potenciadores. La temporada anterior debe estar liquidada y finalizada.
6. Verificar que los cuatro precios on-chain coincidan con los valores elegidos para esa temporada; no imponer los valores predeterminados de otras temporadas.
7. Confirmar direcciones de `DevelopmentTreasury`, `CreatorTreasury`, `MerklePrizeVault` y gestor de liquidez.
8. No continuar si una dirección de tesorería no está verificada o si el destino de liquidez no puede recibir y administrar los fondos.

## 3. Parámetros de despliegue

Los scripts aceptan parámetros de entorno y contemplan World Chain Mainnet (480) con confirmaciones explícitas. `SEASON_DURATION_DAYS`, `LAND_PRESALE_DURATION_SECONDS`, `LAND_PRICE_WLD`, `COMBAT_AVATAR_PRICE_WLD`, `SHIELD_PRICE_WLD` y `ATTACK_BOOST_PRICE_WLD` se configuran de forma independiente en cada temporada. La duración de preventa predeterminada es 72 horas, pero puede cambiarse; la duración de temporada predeterminada es 15 días, pero también es configurable. El margen de inicio cubre el mayor entre la preventa configurada y el valor predeterminado contractual vigente (72 horas), más tiempo de preparación; así se pueden cambiar los valores antes de que comience la preventa predeterminada. Los precios y la duración de preventa quedan congelados al comenzar la preventa; el contrato impide modificar los parámetros desde ese instante. `deploy-season-modules.js` verifica los parámetros guardados on-chain y exige margen suficiente para completar el despliegue antes de que empiece la preventa.

| Variable | Default | Estado |
|---|---:|---|
| `LAND_PRICE_WLD` | 1 en testnet | Configurable por temporada; Mainnet exige valor explícito |
| `COMBAT_AVATAR_PRICE_WLD` | 2.5 en testnet | Configurable por temporada antes del inicio de la preventa |
| `SHIELD_PRICE_WLD` | 0.05 | Configurable por temporada antes del inicio de la preventa |
| `ATTACK_BOOST_PRICE_WLD` | 0.05 | Configurable por temporada antes del inicio de la preventa |
| `CONSUMABLE_PRIZE_BPS` | 7250 | Reparto fijo aprobado |
| `CONSUMABLE_DEVELOPMENT_BPS` | 1250 | Reparto fijo aprobado |
| `CONSUMABLE_CREATOR_BPS` | 1000 | Reparto fijo aprobado |
| `CONSUMABLE_LIQUIDITY_BPS` | 500 | Reparto fijo aprobado |
| `LAND_PRESALE_DURATION_SECONDS` | 259200 | Duración configurable de la preventa por temporada (predeterminado 72 h) |
| `SEASON_DURATION_DAYS` | 15 | Duración configurable de la temporada; tres fases iguales |
| `SEASON_START_DELAY_SECONDS` | máximo(preventa configurada, 72 h) + 3600 s | Debe cubrir la ventana contractual vigente y el margen de preparación |
| `LIQUIDITY_CLY_MINT_CAP` | requerido al desplegar `SeasonLiquidityManager` (obligatorio Mainnet) | Cap de emisión CLY aprobado para la tesorería de liquidez |
| `LIQUIDITY_CLY_MINT_AMOUNT` | requerido al desplegar `SeasonLiquidityManager` (obligatorio Mainnet) | CLY semilla aprobado, no superior al cap |
| `LIQUIDITY_TREASURY_ADDRESS` | vacío | No apuntar a un router/EOA sin gestor probado |
| `DEVELOPMENT_TREASURY_ADDRESS` | requerido | Dirección verificada |
| `CREATOR_TREASURY_ADDRESS` | requerido | Dirección verificada |

La duración de preventa se guarda por temporada en `SeasonManager` mediante `setLandPresaleDuration`; su valor predeterminado es 72 horas, pero puede ser cualquier cantidad de segundos uint64, incluso cero. La duración total se configura en días enteros al crear cada temporada. Los precios de parcelas, avatares, escudos y potenciadores se configuran por temporada en `SeasonManager` y quedan congelados al comenzar la preventa. La duración de preventa también se congela en ese momento; el panel programa el inicio con margen suficiente para configurar los valores antes de esa fecha. El reparto de parcelas, avatares y consumibles es fijo: 72,5/12,5/10/5. `CombatConsumables` y los scripts rechazan cualquier reparto alternativo. Mainnet exige que el despliegue proporcione explícitamente los precios económicos aprobados.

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
- Al cerrarse la preventa, exactamente al inicio de la temporada, se procesa también el remanente acumulado aunque no complete un lote de 10. Durante la temporada continúa la acumulación por lotes; el remanente final puede procesarse al cierre.
- `SeasonalLandSale` registra cada transferencia de esa reserva en `SeasonLiquidityManager`. `seedPool` rechaza cualquier máximo de WLD superior al importe efectivamente registrado por ventas de parcelas, por lo que el 5% de avatares/consumibles no puede financiar la primera posición.
- La contraparte CLY procede de la tesorería del proyecto. `seedPool` verifica que el destino de la asignación CLY sea el propio manager y que el máximo usado no supere `SeasonToken.liquidityMinted`. El mint administrativo es una ruta separada, previa al inicio y limitada a un destino fijo y a un cap explícito; no crea elegibilidad ni ranking.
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
- `finalize-merkle-season.js` recorre todas las temporadas configuradas y obtiene los módulos desde SeasonManager; `SEASON_ID` es opcional para limitar la ejecución a una sola temporada. El workflow `.github/workflows/merkle-season-finalizer.yml` está desactivado por defecto y no inicia runner hasta que `ENABLE_MERKLE_FINALIZER=YES`.
- La wallet del worker debe ser separada y tener saldo suficiente para el gas, que en World Chain se paga en WLD. El administrador concede `setAuthorizedFinalizer(seasonId, wallet, true)` por temporada; ese permiso solo publica la raíz y puede revocarse con `false`. El administrador también puede cancelar una raíz no finalizada con `cancelMerkleRoot(seasonId)`.
- Configurar en GitHub Actions el secreto `MERKLE_FINALIZER_PRIVATE_KEY`, el RPC secreto de la red, y las variables `MERKLE_FINALIZER_NETWORK`, `SEASON_MANAGER_ADDRESS` y `DEPLOYMENT_BLOCK`; `SEASON_ID` es opcional. El script descubre ProductionEngine y MerklePrizeVault desde SeasonManager.
- No existe espera de 24 horas. Tras publicar el ranking definitivo, el administrador ejecuta las tres verificaciones (ranking, billeteras elegibles y cálculos) desde la pestaña administrativa. Solo con 3/3 OK puede lanzar manualmente los claims.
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
