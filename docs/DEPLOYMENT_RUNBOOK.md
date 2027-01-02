## GasReserve y billeteras operativas

La integración de GasReserve, el adaptador Uniswap, las firmas pendientes de Safe/tesorería y la automatización Keeper están detalladas en [GAS_RESERVE_SETUP.md](./GAS_RESERVE_SETUP.md). No activar la automatización hasta completar esas firmas y cargar los secretos cifrados.

# Runbook de despliegue — WORLD COLONIES

Este runbook describe los pasos posteriores a la integración en `main`. Ningún despliegue, aprobación, swap, aporte de liquidez, apertura de ventas o inicio de temporada se ejecuta sin autorización explícita y firma de la wallet correspondiente.

## 1. Estado actual

- La integración de liquidez estacional está incorporada en `main` mediante PR #40 (Squash merge `7813e6a9bf8eed9cc3016e15f14ab12697c67ba7`).
- Los cinco workflows previos a la fusión pasaron en el HEAD de la PR; tres workflows push observados sobre el commit de merge también finalizaron correctamente.
- Antes de desplegar, volver a validar el HEAD exacto que se pretende desplegar y ejecutar el smoke test de fork correspondiente. Los resultados de otro commit no son una aprobación del nuevo HEAD.
- La compilación, las pruebas, la simulación de despliegue y los benchmarks de fork solo validan el commit concreto ejecutado; no equivalen a despliegue ni a prueba operativa en World Chain Mainnet.
- El despliegue Mainnet sigue bloqueado hasta completar el preflight, las decisiones/variables por temporada, la preparación operativa y la autorización explícita.

- No hay despliegue de esta versión en Mainnet ni pool productivo financiado.
- La prueba real World App/MiniKit, Railway, configuración operativa, parámetros de capital LP y despliegue Mainnet siguen pendientes.

## 2. Preflight obligatorio

1. Confirmar el commit exacto de `main` que se desplegará y que los checks de ese código estén verdes.
2. Confirmar chain ID 480, RPC, dirección oficial WLD, tesorerías y direcciones de Uniswap v4.
3. Verificar que `ADMIN_OWNER_ADDRESS` sea la EOA controladora `0xB893...96f8`; validar por separado la Safe `0x9980305c44450fC469b307640F6861eCE6Ec2cA2` como 1/1, con esa EOA como único owner y sin módulos habilitados.
4. Confirmar saldo de ETH nativo para cada EOA operativa; WLD no paga gas en World Chain.
5. Confirmar duración de temporada, precios, direcciones de módulos, pozo y tesorerías.
6. Verificar fondeo explícito de la siembra inicial dual: 1 WLD + 20.000 tokens de la temporada. No asumir que el deployer aporta el WLD.
7. Confirmar que indexador, API, worker y finalizador están listos y que las operaciones de wallet están separadas.
8. No continuar si alguna dirección, permiso, saldo o parámetro no está verificado.

## 3. Parámetros económicos aprobados

- Los precios de parcelas, avatares, escudos y potenciadores son parámetros configurables por temporada; no asumir valores por defecto.
- La duración de temporada y la preventa también se configuran explícitamente por temporada; no fijar una duración implícita. `SeasonManager` rechaza preventas que comiencen en el pasado o antes del cierre de la temporada anterior.
- Reparto contractual único de todos los ingresos de la DApp: 72,5% premios / 12,5% desarrollo y operación (incluido el gas de la DApp) / 10% creador / 5% liquidez.
- Seed inicial Uniswap v4: 1 WLD + 20.000 tokens de la temporada; el ratio solo determina el precio de apertura, no un precio fijo. El rango de la posición inicial requiere `INITIAL_POOL_TICK_LOWER` y `INITIAL_POOL_TICK_UPPER` explícitos; no se reutiliza por defecto el rango de la posición secundaria.
- Uniswap v4: fee 0,30% (3000), tick spacing 60 y Hook regulador con dirección CREATE2 válida. El Hook impide agotar la reserva de tokens de temporada sin fijar el precio.
- Los precios se configuran por temporada antes del inicio y quedan congelados al comenzar.
- La duración se configura al crear la temporada; las tres fases son iguales.

## 4. Despliegue Mainnet y Safe

Usar los scripts de despliegue del directorio `contracts` según el estado de la red; no ejecutar dos rutas sobre la misma temporada.

Antes de firmar, verificar:
- chain ID 480 y bytecode de cada dependencia.
- direcciones de WLD, tesorerías y contratos Uniswap v4.
- `ADMIN_OWNER_ADDRESS` como EOA controladora; validar la Safe 1/1 por separado. No usar la dirección Safe como `ADMIN_OWNER_ADDRESS`.
- relaciones entre SeasonManager, ProductionEngine, LandProgression, CombatEngine, CombatConsumables, ventas y MerklePrizeVault.
- módulo 9 de consumibles operativo, precios correctos y ventas autorizadas.
- pausas, límites, roles y permisos de minter/finalizer.
- ventas detenidas hasta completar todas las verificaciones.

No pegar claves privadas en chat, issues, repositorio ni logs. Las firmas de Safe y transacciones Mainnet las realiza el usuario desde su wallet.
- Aislar claves: `DEPLOYER_PRIVATE_KEY` es la única cuenta por defecto de Hardhat para despliegue/verificación; `OPERATOR_PRIVATE_KEY` la cargan explícitamente Lifecycle Keeper y cierre manual de recuperación; `MERKLE_FINALIZER_PRIVATE_KEY` la carga únicamente el publicador Merkle. Nunca usar una clave de keeper como signer general de despliegue.

## 5. Liquidez Uniswap v4

La integración incluye `SeasonLiquidityHook`, desplegado con CREATE2 y asociado al `PoolKey`. La integración está incorporada en `main`; el commit exacto que se despliegue debe validarse con CI y smoke test de fork antes de cualquier operación Mainnet. Aún no está desplegada en Mainnet ni existe un pool productivo financiado; siguen siendo obligatorios el preflight, la configuración de parámetros y la autorización/firma de las operaciones reales.

- La primera posición se inicializa con 1 WLD + 20.000 tokens de la temporada, en una operación atómica. El origen de ambos activos debe estar provisionado y verificado explícitamente; el script no debe transferir fondos de forma implícita.
- El precio inicial surge de la proporción aportada. No se garantiza ni se fija un precio posterior.
- El 5% WLD de todas las ventas comerciales se acumula en `SeasonLiquidityManager`.
- Un contador global por temporada suma unidades de parcelas, avatares, escudos, potenciadores y demás artículos. Cada 10 unidades dispara un intento de aporte LP secundario.
- El contador sigue activo desde la apertura de preventa hasta el segundo exacto del snapshot final de temporada. El remanente menor a 10 se procesa solo en ese snapshot final, nunca al cierre de preventa.
- Los aportes secundarios usan el precio vigente del pool, consultado on-chain mediante `StateLibrary`, sin ratio fijo y sin swaps. WLD no utilizado queda pendiente.
- La posición secundaria es una NFT distinta de la posición inicial y usa fee 3000, tick spacing 60 y rango −887.220/+887.220.
- El Hook forma parte del `PoolKey` al inicializar el pool. Lleva inventario por pool y revierte swaps o retiros que lo dejen por debajo de `SEASON_TOKEN_MIN_POOL_RESERVE`.
- `SEASON_TOKEN_MIN_POOL_RESERVE` debe definirse explícitamente por temporada; no existe un mínimo económico predeterminado.
- El deploy nunca inicializa el pool. Durante la configuración, el owner autoriza `OPERATOR_ADDRESS` como `seedAutomationKeeper` mediante la operación Safe generada. El Keeper de ciclo de vida espera el inicio exacto de la preventa y verifica los 20.000.000 tokens completos en Development Treasury, su vínculo con el manager y 1 WLD disponible en `SeasonLiquidityManager`; entonces ejecuta el seed atómico de 1 WLD + 20.000 tokens y abre las ventas. Si falta cualquier requisito, no abre ventas. El 1 WLD debe provisionarse explícitamente antes de la ventana de preventa.
- No utilizar el pozo de premios ni las tesorerías de desarrollo/creador para financiar liquidez.
- Las comisiones de ambas posiciones LP se cobran una vez cada 24 horas: WLD directo a la tesorería fija del creador y token de temporada intercambiado en el mismo pool por WLD para esa misma cuenta. El contrato cobra ambas posiciones atómicamente y el Keeper usa `minWldOut` calculado con la tolerancia explícita `SEASON_LP_FEE_MAX_SLIPPAGE_BPS`.
- El workflow `Seasonal LP fee keeper` de GitHub Actions es independiente de Render, hace polling horario para reintentos y el contrato solo permite una liquidación exitosa cada 24 horas. Está deshabilitado por defecto y solo corre en `main` con `SEASON_LP_FEE_KEEPER_ENABLED=YES`. Antes de habilitarlo, desplegar la versión actualizada, configurar `SEASON_LIQUIDITY_MANAGER_ADDRESSES`, `SEASON_LP_FEE_KEEPER_ADDRESS`, `SEASON_LP_FEE_MAX_SLIPPAGE_BPS` y los secretos `SEASON_LP_FEE_KEEPER_PRIVATE_KEY` y `WORLDCHAIN_RPC_URL`. La dirección del Keeper debe coincidir con la EOA autorizada on-chain. El owner puede rotar esa EOA.


## 6. World App / MiniKit

- El cliente productivo corre dentro de World App sobre World Chain Mainnet.
- Mantener `WC_WORLD_APP_BATCH_READY=false`.
- En dispositivo real validar aprobación WLD + compra agrupada atómica con 1, 5, 10, 25, 50 y 100 parcelas; verificar UserOperation, receipt, eventos, débitos, reparto y NFTs.
- Probar también compras individuales, consumibles, claims y navegación.
- Solo habilitar el flag después de completar y documentar la matriz end-to-end. La simulación Hardhat no demuestra límites ni aceptación de MiniKit.

## 7. Render: indexador y PostgreSQL

El Blueprint `world-colonies-production` está preparado en Render con `autoSync=false`. No hay recursos provisionados ni cargos de hosting. La configuración está en `render/DEPLOYMENT.md`.

Orden:
1. Aprobar expresamente el gasto y provisionar el Blueprint con PostgreSQL privado y el servicio web `ranking-indexer`.
2. Configurar `DATABASE_URL`, RPC Mainnet, SeasonManager y bloque real de despliegue.
3. Confirmar `/health` con chain ID 480 y DB conectada; probar `/api/seasons/<seasonId>/ranking`.
4. Configurar `rankingApiUrl` en el frontend y validar desde World App.
5. El Keeper diario de comisiones LP corre en GitHub Actions, no en Render; mantenerlo deshabilitado hasta desplegar y verificar los contratos y configurar sus secretos/variables. El lifecycle Keeper, el publicador Merkle y el auditor Merkle también corren fuera del Blueprint. Habilitarlos solo después de configurar la Safe, autorizar roles separados por temporada y cargar las claves dedicadas.
6. Verificar logs, persistencia de PostgreSQL y recuperación de escaneos.

No activar Keeper ni finalizador solo por crear los servicios. Mantener secretos exclusivamente en variables cifradas de Render.

## 8. Cierre de temporada y ranking

- El indexador debe reconstruir score, métricas, parcelas y snapshot al bloque exacto.
- Tras el cierre exacto y la liquidación de producción, el finalizador publica automáticamente la raíz Merkle. El auditor usa un RPC separado y una implementación independiente del indexador para verificar ranking/raíz, wallets/elegibilidad y cálculo de premios; registra los tres resultados on-chain.
- Solo el auditor EOA autorizado puede escribir las tres verificaciones. El owner no puede marcarlas manualmente ni omitirlas; cuando las tres están correctas, el administrador ejecuta manualmente `finalizeSeason` para habilitar claims.
- Finalizador y auditor son EOAs distintas, con permisos limitados por temporada y revocables por Safe. El finalizador solo publica la raíz; el auditor solo registra verificaciones. Ninguno administra ventas, módulos ni tesorerías.
- El ganador debe cumplir la elegibilidad, quemar el token de la temporada equivalente a su puntuación exacta y recibir WLD en la misma transacción atómica.
- Ambas wallets necesitan ETH nativo suficiente para gas. No usar la Safe ni la Keeper de LP como finalizador o auditor.

## 9. Condiciones de no-go

No desplegar ni abrir ventas si:
- CI del commit elegido no está verde.
- falta autorización explícita o firma Safe.
- chain ID, WLD, tesorerías, módulos o roles no están verificados.
- no está aprobado el mínimo de reserva de token de temporada o no se provisionó explícitamente el WLD del seed dual.
- MiniKit no pasó prueba real (mantener flag desactivado).
- indexador/API no está disponible y verificado.
- Keeper/finalizador carecen de claves separadas, permiso limitado o presupuesto ETH revisado.
- no se completó la revisión interna de permisos e invariantes.
- el Keeper diario de comisiones LP no tiene configurado el límite explícito de slippage o no se verificó la prueba real de cobro, swap en el mismo pool y transferencia al creador.

No crear infraestructura paga, mover fondos, aprobar allowances, sembrar pools, desplegar contratos ni iniciar temporada sin autorización expresa.
