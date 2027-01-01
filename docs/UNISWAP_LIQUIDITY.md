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

El 5% de WLD de todos los ingresos de la DApp se destina a liquidez. El disparador es un **contador único por temporada de unidades vendidas**, compartido por parcelas, avatares y consumibles (escudos y potenciadores). Cada unidad efectivamente vendida suma una unidad al contador, sin importar el producto ni si varias unidades se compraron en una sola transacción. Al alcanzar cada bloque de 10 unidades, el contrato central de liquidez procesa automáticamente el aporte correspondiente. No existen contadores separados por categoría ni un lote exclusivo de parcelas.\n\nEl contador y los importes se acumulan durante todo el ciclo comercial: desde la apertura de la preventa hasta el segundo exacto del snapshot final de temporada. La finalización de la preventa no reinicia el contador ni provoca un vaciado del remanente. Las ventas de avatares y consumibles que ocurran durante sus ventanas habilitadas se incorporan al mismo contador global. En el snapshot final se detienen las ventas y se procesa una sola vez el remanente inferior a 10 unidades. El cierre debe ser idempotente.\n\nCada contrato de venta transfiere al `SeasonLiquidityManager` el 5% WLD de sus cobros y comunica la cantidad de unidades vendidas en la misma operación atómica. El gestor verifica la recepción, acumula WLD y mantiene el registro global de unidades/bloques; al completar diez unidades ejecuta o programa de forma determinista el aporte con WLD acumulado y los tokens de temporada disponibles. Si la composición de activos o el rango no permite una incorporación segura, los fondos permanecen en el gestor para el siguiente intento, sin perderse ni desviarse. La contraparte de tokens de temporada procede de la reserva ya existente; no se acuñan tokens por venta. No se usan fondos del pozo de premios ni de las tesorerías de desarrollo/creador.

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

El fee tier aprobado es **0,30% (`3000`)**, con **tick spacing 60**. El precio inicial de referencia aprobado es **0,00005 WLD por CLY**. `SeasonLiquidityManager.seedPool()` valida la codificación Q64.96 exacta correspondiente, teniendo en cuenta el orden de direcciones de WLD/CLY; ambos tokens usan 18 decimales. El rango amplio usado y validado en la simulación va de `-887220` a `887220`, en múltiplos de 60. Esto no fija el capital ni el tamaño de la posición. No crear ni inicializar el pool hasta verificar ambos saldos y contar con aprobación explícita del cap CLY y de la posición.

Uniswap v3 queda como alternativa técnica, no como la ruta inicial prevista.

## Tesorería CLY y precio de referencia

La tesorería de liquidez se abastece antes de la temporada mediante un **mint administrativo inicial, explícito y limitado exclusivamente a liquidez**, con una cantidad máxima aprobada por temporada. Ese mint no genera elegibilidad ni puntuación de ranking. Los CLY quedan en la tesorería hasta que se incorporen al pool junto con WLD acumulados. El contrato del pool/gestor no acuña tokens.

Cada aporte posterior utiliza CLY ya existentes en esa tesorería mediante transferencia. **No se hace mint por cada aporte de WLD ni por las compras de CLY de los usuarios**: las compras son swaps contra las reservas que ya existen en el pool. La producción de parcelas es la única otra fuente de emisión y conserva su propio límite productivo.

El precio de referencia para las simulaciones y la planificación inicial es **0,00005 WLD por CLY**. No es una garantía de precio de mercado ni una orden de reequilibrio automático: al agregar liquidez, el gestor debe validar el precio/rango vigente, los importes y los límites de slippage. Los escenarios numéricos históricos de tamaño de posición no constituyen una obligación de aportar capital personal ni una cantidad aprobada de emisión. La posición unilateral inicial se financia exclusivamente con 20.000 tokens de temporada, sin WLD. El 5% WLD acumulado de las ventas de la DApp queda en `SeasonLiquidityManager` para los aportes posteriores, junto con la contraparte de tokens de temporada de la reserva; no se presupone ningún aporte personal.

## Limitación de testnet

La integración productiva utiliza exclusivamente los contratos oficiales de Uniswap v4 en World Chain Mainnet (chain ID 480). Las direcciones se deben verificar por bytecode y red antes de habilitar el módulo; el cliente no debe apuntar a contratos de otras redes.

## Secuencia pendiente de integración

1. Desplegar y verificar SeasonToken en World Chain Mainnet solo después de la revisión interna de seguridad y autorización explícita.
2. Confirmar la dirección oficial de WLD en World Chain y verificar ambos tokens por chain ID.
3. El precio inicial 0,00005 WLD/CLY, fee tier 0,30% (`3000`) y tick spacing 60 están aprobados. La posición activa secundaria usa el rango práctico más amplio aprobado: ticks −887.220 a +887.220. La posición unilateral inicial sigue siendo separada y utiliza solo 20.000 tokens de temporada, sin WLD.
4. Conectar las ventas de parcelas, avatares, escudos y potenciadores a un contador global por temporada en `SeasonLiquidityManager`: cada unidad vendida suma una, cada 10 unidades activa un aporte y el remanente se procesa únicamente en el snapshot final. El 5% WLD de cada venta se transfiere al gestor en la misma transacción. La contraparte de tokens de temporada se toma de la reserva existente.
5. Inicializar el pool y crear la posición unilateral inicial durante la preventa con exactamente 20.000 tokens de temporada y cero WLD. La posición activa posterior es una segunda NFT independiente, en ticks −887.220/+887.220, fee 3000 y spacing 60.
6. Configurar y verificar el mint administrativo previo al inicio, restringido a la tesorería fija y al cap CLY aprobado para la temporada; no genera elegibilidad ni ranking.
7. Aportar la contraparte CLY aprobada, sin crear elegibilidad artificial.
8. Verificar el pool con Factory.getPool y consultar su liquidez.
9. Publicar la URL del pool en `web/config.js`.
10. Probar compra/venta real y comprobar que las operaciones de mercado no modifican la puntuación histórica ni los puntos de ranking.

No se ha creado ningún pool productivo ni se ha aportado liquidez real. La rama ya incorpora el contador único en `SeasonLiquidityManager`, los informes atómicos de unidades de parcelas, avatares, escudos y potenciadores, y el cierre idempotente desde la primera toma del snapshot de producción. La siembra inicial quedó fijada en exactamente 20.000 tokens de temporada; el resto del cap/reserva de 20.000.000 queda separado. La rama ya incorpora el procesamiento automático de los lotes listos y del remanente final hacia una segunda posición v4 activa independiente, en el rango aprobado −887.220/+887.220. La aportación empareja WLD con 20.000 CLY por WLD usando la referencia 0,00005 WLD/CLY; nunca modifica la NFT unilateral inicial. Si no hay CLY suficiente o PositionManager rechaza la operación, la llamada de venta no se revierte y el WLD permanece pendiente para reintento mediante `processPendingLiquidity`. La cantidad máxima transferible queda limitada a los saldos emparejados; el cálculo usa el precio inicial como referencia y el límite de importes impide gastar más que los saldos previstos. **Sigue pendiente validar la ruta completa en fork contra el PositionManager/PoolManager reales y obtener CI verde en el último commit.** El despliegue de Mainnet continúa bloqueado.

## Comisiones de la posición LP

Las comisiones de swap que genere la posición de liquidez del protocolo se contabilizan en una tesorería de comisiones separada. No se reinvierten automáticamente en la posición ni se mezclan con el pozo de premios, el 5% de ventas destinado a liquidez o el capital principal del pool.

El gestor recoge las comisiones como máximo una vez por día por posición/temporada. La recolección diaria solo acumula y contabiliza WLD y CLY; no vende CLY ni distribuye fondos. Al finalizar y liquidarse la temporada se realiza una recolección final:

- El WLD acumulado se transfiere al creador.
- El CLY acumulado se intercambia por WLD contra el pool autorizado de esa temporada; el WLD obtenido se transfiere al creador.
- Si la conversión no cumple los límites de slippage, impacto de precio o liquidez, el CLY queda pendiente en tesorería y se reintenta más adelante. No se fuerza la venta ni se utiliza el capital principal de la posición.

La liquidación debe ser idempotente y auditable, con registro por token de lo cobrado, convertido y transferido. Los parámetros concretos de ejecución y la arquitectura del gestor siguen pendientes de definición e implementación. Ver [Comisiones del AMM y tesorería del creador](AMM_FEES_AND_TREASURY.md).
