# Estado de desarrollo — WORLD COLONIES

## Trabajo activo

- Revisión e implementación integral de liquidez estacional en la rama `feature/seasonal-unilateral-liquidity`.
- PR #39 permanece abierta, en draft y sin fusionar.
- La integración incluye `SeasonLiquidityManager`, `SeasonLiquidityHook`, despliegue CREATE2 y pruebas de callback.
- No se ha ejecutado ninguna transacción de despliegue, inicialización de pool ni aporte LP en Mainnet o Sepolia.

## Decisiones económicas vigentes

- Reparto único de todos los ingresos comerciales: 72,5% pozo de premios / 12,5% desarrollo y operación / 10% creador / 5% liquidez.
- Cada temporada despliega su propio ERC-20. No existe un token global fijo CLY ni un precio de mercado garantizado.
- El pool inicial se crea con 1 WLD + 20.000 tokens de la temporada. La proporción determina el precio de apertura y no fija el precio posterior. El rango de ticks de la posición inicial debe configurarse explícitamente por temporada; no se presume que sea el rango de la posición secundaria.
- La duración de preventa se configura explícitamente por temporada; no tiene default. La apertura debe quedar después del margen de preparación y del cierre de la temporada anterior, sin solapamientos.
- El WLD inicial debe estar provisionado explícitamente en `SeasonLiquidityManager`; no se toma del 5% de ventas ni se transfiere automáticamente desde el deployer.
- La reserva de tesorería tiene un cupo máximo de 20.000.000 de tokens por temporada; los 20.000 tokens del seed inicial se descuentan de ese saldo.
- `SEASON_TOKEN_MIN_POOL_RESERVE` es un parámetro explícito de cada temporada. No hay un mínimo económico predeterminado ni un límite arbitrario por wallet.

## Contador global y liquidez automática

- Parcelas, avatares, escudos, potenciadores y demás productos comerciales comparten el contador global de unidades vendidas.
- Cada 10 unidades genera un lote de aporte LP.
- El conteo continúa desde la apertura de la preventa hasta el segundo exacto del snapshot final de temporada.
- El cierre de preventa no liquida ni reinicia el contador. El remanente inferior a 10 se procesa solo en el snapshot final.
- Los aportes secundarios usan el precio vigente del pool mediante `StateLibrary`, sin swaps; el WLD no emparejado queda pendiente.
- La posición secundaria es una NFT separada de la posición inicial, fee 3000, tick spacing 60 y rango `-887220` a `+887220`.

## Regulación Uniswap v4

- `SeasonLiquidityHook` forma parte del `PoolKey` desde la inicialización.
- El Hook se despliega mediante CREATE2 y valida los bits exactos de permisos `0x3550`.
- Registra el inventario del token de temporada en alta/baja de liquidez, swaps y donaciones.
- Revierte atómicamente swaps y retiros que dejarían el inventario por debajo del mínimo configurado.
- `SeasonLiquidityManager` valida que el Hook corresponde al PoolManager, WLD y token de temporada correctos, y que el propio gestor está autorizado como creador del pool.
- La posición inicial y la secundaria tienen operaciones separadas de aumento, retiro y cobro de comisiones.
- Las comisiones de ambas posiciones deben cobrarse automáticamente una vez al día: WLD directo a la cuenta del creador y token de temporada convertido en el mismo pool a WLD para esa misma cuenta. `collectDailyFees` aplica el intervalo on-chain de 24 horas y solo puede ejecutarlo la EOA Keeper configurada; el workflow de polling horario queda deshabilitado hasta habilitación explícita y validación de CI/fork; el contrato limita las liquidaciones exitosas a una cada 24 horas.

## Administración y despliegue

- `ADMIN_OWNER_ADDRESS` es la EOA controladora de la Safe; no es la dirección del contrato Safe.
- La Safe se valida por separado como 1/1, con la EOA aprobada como único owner y sin módulos habilitados.
- El script no transfiere WLD automáticamente ni inicializa el pool por defecto. `SEED_INITIAL_POOL=false` hasta que exista fondeo explícito y autorización.
- No fusionar la PR ni desplegar Mainnet sin autorización expresa.
- No habrá auditoría externa paga.

## Validación pendiente

1. Obtener CI verde en el HEAD más reciente.
2. Validar los tests de `SeasonLiquidityManager` y `SeasonLiquidityHook`, incluido el cambio de precio entre seed y aporte secundario.
3. Ejecutar el smoke test real de Uniswap v4 en un fork local de World Chain Mainnet: CREATE2 Hook, seed dual y posición secundaria.
4. Revisar todos los módulos de venta y el cierre de temporada contra el contador global y el split 72,5/12,5/10/5.
5. Mantener la PR #39 en draft hasta completar la validación y recibir autorización de merge/despliegue.

## Infraestructura y gastos

- CI PostgreSQL usa un contenedor temporal de GitHub Actions; no usa Render ni Railway.
- No se ha creado una base de datos de producción ni se han activado servicios pagos.
- No almacenar secretos, URLs privadas con credenciales, claves RPC privadas ni claves de wallet en este documento.
