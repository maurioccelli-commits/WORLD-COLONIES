# Mercado y liquidez de tokens de temporada — Uniswap v4

## Decisiones vigentes

- Cada temporada despliega su propio ERC-20. No existe un token global permanente; el gestor obtiene la dirección del token de temporada desde `SeasonManager.seasons(seasonId)`.
- El pool de cada temporada es WLD / token de esa temporada.
- La inicialización y la primera posición LP se realizan conjuntamente con **1 WLD + 20.000 tokens de esa temporada**. Ambos activos son necesarios. La proporción solo establece el precio de apertura; no garantiza ni fija el precio de mercado posterior.
- No ejecutar seed, inicialización ni transferencia de fondos automáticamente desde el script de despliegue. La fuente del WLD inicial debe estar provisionada explícitamente y verificarse antes de habilitar el lanzamiento.
- Fee tier: **0,30% (`3000`)**; tick spacing: **60**.
- El rango de la posición inicial debe configurarse expresamente por temporada mediante `INITIAL_POOL_TICK_LOWER` y `INITIAL_POOL_TICK_UPPER`; no se asume un rango inicial no aprobado.
- La posición LP secundaria de aportes automáticos es una NFT distinta, propiedad de tesorería, en rango **−887.220 a +887.220**. No se mezcla con la posición inicial.
- Los aportes secundarios no hacen swaps ni aplican un ratio fijo token/WLD. Deben consultar el precio actual del pool, calcular la cantidad emparejada y contabilizar exactamente lo gastado; cualquier WLD no utilizado queda pendiente.
- El contrato `SeasonLiquidityHook` forma parte del `PoolKey` desde la inicialización. Lleva una contabilidad por pool de entradas y salidas del token de temporada mediante callbacks de liquidez, swap y donación. Revierte atómicamente swaps y retiros que dejen el inventario por debajo del mínimo configurado. No fija el precio ni sustituye la liquidez del pool.
- La reserva mínima del regulador debe ser un parámetro explícito y configurable; no se inventa un umbral económico ni un límite arbitrario por wallet.

## Distribución de ingresos

Todos los ingresos comerciales de la DApp (parcelas, avatares, escudos, potenciadores y demás artículos) se distribuyen así:

- 72,5% pozo de premios.
- 12,5% desarrollo y operación.
- 10% creador.
- 5% liquidez.

El 5% se envía al `SeasonLiquidityManager`, no a una EOA manual.

## Contador global y aportes automáticos

Un único contador por temporada suma unidades vendidas en todas las categorías comerciales. Cada 10 unidades genera un lote de liquidez. La cuenta corre continuamente desde la apertura de la preventa hasta el segundo exacto del snapshot final de temporada; el cierre de preventa no reinicia ni liquida el remanente. El remanente inferior a 10 unidades se trata únicamente en el cierre definitivo/snapshot de temporada.

Cada módulo de venta transfiere el 5% WLD y registra sus unidades de forma atómica. Si un aporte LP no puede ejecutarse, la compra no debe perder fondos: el WLD queda pendiente para reintento. En el snapshot final se cierra el contador una sola vez y se procesa el remanente.

## Responsabilidades contractuales

- `SeasonManager`: despliega y registra el token ERC-20 específico de la temporada.
- `SeasonLiquidityManager`: recibe el 5%, registra unidades vendidas, gestiona lotes, posiciones LP y saldos pendientes.
- Hook regulador v4: aplica el mínimo de inventario del token de temporada en el pool y bloquea atómicamente swaps que lo violen.
- `AdminAssetController`: administra grants de parcelas/avatares; no regula swaps.
- El Hook no debe ser sustituido por una comprobación posterior fuera de la transacción ni por un simple monitor de saldo.

## Requisitos técnicos de Uniswap v4

`SeasonLiquidityHook` usa `IHooks`, `Hooks`, `BalanceDelta` y las estructuras oficiales de `@uniswap/v4-core` 1.0.2. Sus permisos (`beforeInitialize`, `afterInitialize`, `afterAddLiquidity`, `afterRemoveLiquidity`, `afterSwap` y `afterDonate`) coinciden con los bits bajos `0x3550` de su dirección. `SeasonLiquidityHookDeployer` ejecuta CREATE2 y el script verifica la dirección calculada antes de continuar. El Hook queda asociado al pool en el `PoolKey` y no puede añadirse a un pool ya inicializado sin Hook.

La lógica actual interpreta `BalanceDelta` desde el punto de vista del caller: delta negativo significa que el pool recibe token de temporada; delta positivo significa que el pool lo entrega. Los callbacks de alta/baja de liquidez y swap actualizan el inventario de forma atómica; `afterDonate` suma donaciones. Los tests unitarios verifican entradas, salidas, retiros, donaciones y reversión por debajo del mínimo. La integración real debe seguir validándose en el fork de World Chain con `PoolManager` y `PositionManager` oficiales.

Para leer el estado del pool en lógica on-chain, usar `StateLibrary` sobre `PoolManager`; `StateView` es principalmente una interfaz de lectura externa/off-chain. La lectura de `sqrtPriceX96` debe respetar el orden `currency0/currency1` y la conversión de unidades. El precio vigente no se reemplaza por un ratio histórico fijo.

## Parámetros y tesorerías

La reserva de tesorería tiene un cupo máximo de 20.000.000 de tokens por temporada. El seed inicial de 20.000 tokens sale de ese saldo disponible; no debe sumarse automáticamente como una reserva adicional ni confundirse con el monto inicial del pool. El cupo no equivale a aportar 1.000 WLD ni implica un precio garantizado.

La tesorería de desarrollo y la tesorería del creador son independientes. El `ADMIN_OWNER_ADDRESS` del despliegue debe ser la EOA firmante/controladora de la Safe, no la dirección de la Safe; la Safe se valida por separado verificando su owner y threshold.

## Estado de implementación y bloqueo de producción

La rama actual ya incorpora el Hook regulador CREATE2, el `PoolKey` enlazado al Hook, consulta de precio vigente mediante `StateLibrary` para aportes secundarios, seed dual y configuración explícita del mínimo de reserva. **Sigue sin estar lista para producción hasta que compile, pasen los tests unitarios y el smoke test real de v4 en fork, y todos los checks de CI estén verdes.**

No se debe desplegar, inicializar un pool productivo, aportar liquidez ni habilitar ventas hasta verificar el mínimo de reserva elegido para esa temporada, provisionar explícitamente 1 WLD al `SeasonLiquidityManager`, ejecutar la inicialización solo con autorización expresa, completar el smoke test de fork, validar EOA/Safe, y obtener CI verde.

## Referencias oficiales

- [Uniswap v4 Hooks](https://developers.uniswap.org/docs/protocols/v4/concepts/hooks)
- [Hook Deployment y minería CREATE2](https://developers.uniswap.org/docs/protocols/v4/guides/hooks/hook-deployment)
- [Swap Hooks](https://developers.uniswap.org/docs/protocols/v4/guides/hooks/swap-hooks)
- [Reading Pool State](https://developers.uniswap.org/docs/protocols/v4/guides/read-pool-state)
- [StateView](https://developers.uniswap.org/docs/protocols/v4/guides/state-view)
