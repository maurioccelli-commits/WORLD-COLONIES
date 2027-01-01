# Mercado y liquidez de tokens de temporada — Uniswap v4

## Decisiones vigentes

- Cada temporada despliega su propio ERC-20. No existe un token global fijo CLY; el gestor obtiene la dirección desde `SeasonManager.seasons(seasonId)`.
- El pool de cada temporada es WLD / token de esa temporada.
- La inicialización y la primera posición LP se realizan conjuntamente con **1 WLD + 20.000 tokens de esa temporada**. Ambos activos son necesarios. La proporción solo establece el precio de apertura; no garantiza ni fija el precio de mercado posterior.
- No ejecutar seed, inicialización ni transferencia de fondos automáticamente desde el script de despliegue. La fuente del WLD inicial debe estar provisionada explícitamente y verificarse antes de habilitar el lanzamiento.
- Fee tier: **0,30% (`3000`)**; tick spacing: **60**.
- La posición LP secundaria de aportes automáticos es una NFT distinta, propiedad de tesorería, en rango **−887.220 a +887.220**. No se mezcla con la posición inicial.
- Los aportes secundarios no hacen swaps ni aplican un ratio fijo token/WLD. Deben consultar el precio actual del pool, calcular la cantidad emparejada y contabilizar exactamente lo gastado; cualquier WLD no utilizado queda pendiente.
- Un Hook regulador de Uniswap v4 forma parte del `PoolKey` desde la inicialización. Debe impedir que los swaps agoten el inventario de token de temporada. No fija el precio ni sustituye la liquidez del pool.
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

El Hook debe usar las interfaces oficiales de la versión fijada de `v4-core` / `v4-periphery`. Sus permisos deben coincidir exactamente con los bits bajos de su dirección; el despliegue requiere minería CREATE2 y verificación de que la dirección desplegada coincide con la calculada. El Hook queda asociado al pool en el `PoolKey` y no puede añadirse a un pool ya inicializado sin Hook.

La lógica debe llevar contabilidad coherente del inventario ante swaps, creación de liquidez y retiros de liquidez. Los signos de `BalanceDelta` y la semántica de cada callback deben validarse contra el código oficial y tests de integración; no se aceptan aproximaciones de signo ni ABI inventadas.

Para leer el estado del pool en lógica on-chain, usar `StateLibrary` sobre `PoolManager`; `StateView` es principalmente una interfaz de lectura externa/off-chain. La lectura de `sqrtPriceX96` debe respetar el orden `currency0/currency1` y la conversión de unidades. El precio vigente no se reemplaza por un ratio histórico fijo.

## Parámetros y tesorerías

La reserva de hasta 20.000.000 de tokens por temporada es una reserva de tesorería separada del seed inicial de 20.000 tokens. No equivale a aportar 1.000 WLD ni implica un precio garantizado. Los tokens de la reserva se usan solo mediante operaciones explícitas y autorizadas del gestor.

La tesorería de desarrollo y la tesorería del creador son independientes. El `ADMIN_OWNER_ADDRESS` del despliegue debe ser la EOA firmante/controladora de la Safe, no la dirección de la Safe; la Safe se valida por separado verificando su owner y threshold.

## Estado de implementación y bloqueo de producción

La rama actual contiene contador global, reporting desde ventas y un seed dual en el contrato, pero **no está lista para producción**. En el estado revisado todavía hay una PoolKey sin Hook, cálculo de aportes secundarios basado en un ratio fijo, pruebas heredadas del seed unilateral y documentación histórica que no estaba alineada.

No se debe desplegar, inicializar un pool productivo, aportar liquidez ni habilitar ventas hasta que estén implementados e integrados el Hook regulador, el cálculo de aportes a precio vigente, la configuración de fondeo explícito del seed, la validación EOA/Safe, las pruebas completas y CI verde.

## Referencias oficiales

- [Uniswap v4 Hooks](https://developers.uniswap.org/docs/protocols/v4/concepts/hooks)
- [Hook Deployment y minería CREATE2](https://developers.uniswap.org/docs/protocols/v4/guides/hooks/hook-deployment)
- [Swap Hooks](https://developers.uniswap.org/docs/protocols/v4/guides/hooks/swap-hooks)
- [Reading Pool State](https://developers.uniswap.org/docs/protocols/v4/guides/read-pool-state)
- [StateView](https://developers.uniswap.org/docs/protocols/v4/guides/state-view)
