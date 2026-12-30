# Mercado y liquidez de tokens de temporada — Uniswap

## Diseño

Cada temporada tiene un ERC-20 independiente y su propio pool contra WLD:

- `SeasonToken-S1 / WLD`
- `SeasonToken-S2 / WLD`
- etc.

El reparto contractual de ingresos por ventas de parcelas, avatares y consumibles es:

- 72,5% al pozo de premios.
- 12,5% a desarrollo y operación.
- 10% al creador.
- 5% a liquidez.

El 5% de WLD de las ventas se acumula y se incorpora al pool por lotes, nunca por cada compra individual. Para las parcelas, se procesa un lote cada 10 parcelas vendidas; con el precio inicial predeterminado de 1 WLD por parcela, cada lote acumula 0,50 WLD. Al terminar la preventa de tres días se procesa también el remanente, aunque no complete otras 10 ventas. Las entradas posteriores siguen acumulándose y se procesan por lotes de 10 parcelas. Los fondos permanecen contabilizados y protegidos hasta su incorporación. La contraparte CLY sale de la tesorería de liquidez mediante transferencia, no mediante un mint por operación. No se usa el pozo de premios ni los fondos de desarrollo/creador como contraparte.

La puntuación histórica es independiente del mercado: comprar, vender o transferir CLY no crea ni reduce puntos de ranking. Los puntos solo provienen de producción efectivamente reclamada y robos válidos con botín positivo. Para reclamar un premio, el ganador reúne CLY suficiente y quema exactamente su puntuación final.

## Despliegues oficiales verificados en World Chain Mainnet

Chain ID: `480`.

### Uniswap v3

Direcciones publicadas en la documentación oficial de Uniswap:

| Contrato | Dirección |
|---|---|
| UniswapV3Factory | `0x7a5028BDa40e7B173C278C5342087826455ea25a` |
| NonfungiblePositionManager | `0xec12a9F9a09f50550686363766Cc153D03c27b5e` |
| SwapRouter02 | `0x091AD9e2e6e5eD44c1c66dB50e49A601F9f36cF6` |
| UniversalRouter | `0x8ac7bee993bb44dab564ea4bc9ea67bf9eb5e743` |
| QuoterV2 | `0x10158D43e6cc414deE1Bd1eB0EfC6a5cBCfF244c` |
| Permit2 | `0x000000000022D473030F116dDEE9F6B43aC78BA3` |

La documentación oficial identifica Universal Router como el punto de entrada preferido para swaps ERC-20/NFT. Los pools v3 son instancias separadas y su dirección se consulta en Factory mediante `getPool(tokenA, tokenB, fee)`.

Fuente: https://developers.uniswap.org/docs/protocols/v3/deployments/v3-world-chain-deployments

### Uniswap v4

También hay despliegues oficiales de v4 en World Chain Mainnet, incluidos PoolManager, PositionManager, Quoter, StateView y Universal Router. No se necesita un hook personalizado para que SeasonToken, como ERC-20 estándar, pueda negociarse.

Fuente: https://github.com/Uniswap/docs/blob/main/content/protocols/v4/deployments.mdx

## Elección inicial: Uniswap v4

La integración prevista para el mercado de cada temporada será Uniswap v4 en World Chain Mainnet. SeasonToken es un ERC-20 estándar y no necesita un hook personalizado para tener un pool contra WLD.

Direcciones oficiales publicadas para World Chain (chain ID 480):

| Contrato | Dirección |
|---|---|
| PoolManager | `0xb1860d529182ac3bc1f51fa2abd56662b7d13f33` |
| PositionManager | `0xc585e0f504613b5fbf874f21af14c65260fb41fa` |
| StateView | `0x51d394718bc09297262e368c1a481217fdeb71eb` |
| Quoter | `0xAD02601f1bE313C952AD198c0Cbc3F87f9eE8E63` |
| Universal Router | `0x8ac7bee993bb44dab564ea4bc9ea67bf9eb5e743` |
| Permit2 | `0x000000000022D473030F116dDEE9F6B43aC78BA3` |

Fuente: https://developers.uniswap.org/docs/protocols/v4/deployments

### Inicialización y primera liquidez

Son dos operaciones distintas:

1. **Inicializar el pool:** `PoolManager.initialize()` registra el par, la comisión, el tick spacing, el hook (cero si no se usa hook) y el precio inicial. No exige depositar WLD ni SeasonToken.
2. **Crear la primera posición LP:** se hace mediante PositionManager. Si el rango contiene el precio actual, requiere ambos activos en la proporción correspondiente. Se recomienda inicializar y aportar la primera liquidez en una misma transacción atómica para evitar que un pool vacío quede expuesto a manipulación de precio antes del primer aporte.
3. **Aumentar liquidez después:** el gestor puede añadir más WLD de la reserva de ventas y más SeasonToken de la tesorería cuando los saldos estén disponibles.

Una posición unilateral con solo SeasonToken es técnicamente posible si el rango se fija completamente fuera del precio actual. Pero mientras el precio no entre en ese rango, esa posición no ofrece liquidez activa ni cobra comisiones. No es un sustituto de la primera posición activa.

El fee tier aprobado es **0,30% (`3000`)**, con **tick spacing 60**. El precio inicial de referencia queda fijado en **0,00005 WLD por CLY**. `SeasonLiquidityManager.seedPool()` valida la codificación Q64.96 correspondiente (redondeada hacia abajo al entero representable), teniendo en cuenta el orden de direcciones de WLD/CLY; ambos tokens usan 18 decimales. El rango de ticks, el capital inicial y la política de gestión todavía requieren aprobación y cálculo operativo. No crear ni inicializar el pool hasta verificar ambos saldos.

Uniswap v3 queda como alternativa técnica, no como la ruta inicial prevista.

## Tesorería CLY y precio de referencia

La tesorería de liquidez se abastece antes de la temporada mediante un **mint administrativo inicial, explícito y limitado exclusivamente a liquidez**, con una cantidad máxima aprobada por temporada. Ese mint no genera elegibilidad ni puntuación de ranking. Los CLY quedan en la tesorería hasta que se incorporen al pool junto con WLD acumulados. El contrato del pool/gestor no acuña tokens.

Cada aporte posterior utiliza CLY ya existentes en esa tesorería mediante transferencia. **No se hace mint por cada aporte de WLD ni por las compras de CLY de los usuarios**: las compras son swaps contra las reservas que ya existen en el pool. La producción de parcelas es la única otra fuente de emisión y conserva su propio límite productivo.

El precio de referencia para las simulaciones y la planificación inicial es **0,00005 WLD por CLY**. No es una garantía de precio de mercado ni una orden de reequilibrio automático: al agregar liquidez, el gestor debe validar el precio/rango vigente, los importes y los límites de slippage. El tamaño objetivo de 5.000 WLD + 100 millones de CLY fue un escenario de comparación, no una obligación de aportar capital personal ni una cantidad aprobada de emisión. La financiación real proviene del 5% de ventas y de las compras de CLY en el mercado; el proyecto no presupone aportes personales del creador.

## Limitación de testnet

Los listados oficiales consultados publican direcciones para World Chain Mainnet, pero no un despliegue oficial de Uniswap v3/v4 en World Chain Sepolia (chain ID 4801). La suite actual valida el ERC-20 y la elegibilidad sin depender de un pool real. No se debe inventar una dirección ni apuntar el cliente a contratos de Ethereum Sepolia o Unichain Sepolia.

## Secuencia pendiente de integración

1. Desplegar y verificar SeasonToken en World Chain Mainnet solo después de la revisión interna de seguridad y autorización explícita.
2. Confirmar la dirección oficial de WLD en World Chain y verificar ambos tokens por chain ID.
3. Definir rango de precio, precio inicial, capital y política de gestión; el fee tier 0,30% (`3000`) y tick spacing 60 ya están aprobados.
4. Implementar el procesamiento agrupado del 5% de ventas: cada 10 parcelas y un lote residual al cierre de la preventa de tres días; CLY emparejados mediante transferencia desde la tesorería.
5. Habilitar la preparación y creación inicial del pool durante la preventa, antes del inicio oficial de producción, con ambos activos disponibles.
6. Implementar y probar el mint administrativo inicial restringido a la tesorería de liquidez, con límite explícito por temporada y sin elegibilidad.
7. Aportar la contraparte CLY aprobada, sin crear elegibilidad artificial.
8. Verificar el pool con Factory.getPool y consultar su liquidez.
9. Publicar la URL del pool en `web/config.js`.
10. Probar compra/venta real y comprobar que las operaciones de mercado no modifican la puntuación histórica ni los puntos de ranking.

No se ha creado ningún pool ni se ha aportado liquidez. El contrato puede acumular o transferir el 5% WLD a una tesorería configurada, pero la creación y financiación del pool y la aportación de CLY siguen pendientes. El despliegue de Mainnet continúa bloqueado.

## Comisiones de la posición LP

Las comisiones de swap que genere la posición de liquidez del protocolo se contabilizan en una tesorería de comisiones separada. No se reinvierten automáticamente en la posición ni se mezclan con el pozo de premios, el 5% de ventas destinado a liquidez o el capital principal del pool.

El gestor recoge las comisiones como máximo una vez por día por posición/temporada. La recolección diaria solo acumula y contabiliza WLD y CLY; no vende CLY ni distribuye fondos. Al finalizar y liquidarse la temporada se realiza una recolección final:

- El WLD acumulado se transfiere al creador.
- El CLY acumulado se intercambia por WLD contra el pool autorizado de esa temporada; el WLD obtenido se transfiere al creador.
- Si la conversión no cumple los límites de slippage, impacto de precio o liquidez, el CLY queda pendiente en tesorería y se reintenta más adelante. No se fuerza la venta ni se utiliza el capital principal de la posición.

La liquidación debe ser idempotente y auditable, con registro por token de lo cobrado, convertido y transferido. Los parámetros concretos de ejecución y la arquitectura del gestor siguen pendientes de definición e implementación. Ver [Comisiones del AMM y tesorería del creador](AMM_FEES_AND_TREASURY.md).
