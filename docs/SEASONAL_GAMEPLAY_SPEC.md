# Especificación canónica de juego por temporadas — WORLD COLONIES

**Versión candidata:** `mainnet-season-readiness`  
**PR:** [#29](https://github.com/maurioccelli-commits/WORLD-COLONIES/pull/29). Esta especificación reemplaza las reglas históricas contradictorias de versiones anteriores. La aprobación de CI no autoriza un despliegue Mainnet ni apertura de ventas.

## 1. Principios

- Juego exclusivo de World App sobre World Chain.
- Una temporada tiene su propio SeasonToken, colección de parcelas y colección de avatares.
- Parcelas y avatares son NFT soulbound.
- No se usa VRF, oráculo ni aleatoriedad paga para seleccionar parcelas o resolver combate.
- World ID es opcional y no otorga ventajas.
- Las temporadas no se superponen. La nueva temporada se abre después de la liquidación y finalización de premios de la anterior.

## 2. Temporada y fases

- Duración configurable al crear la temporada; 15 días por defecto.
- Tres fases de igual duración:
  1. Producción.
  2. Producción y ataques.
  3. Guerra total.
- Con 15 días, cada fase dura 5 días.
- Ataques habilitados solo en fases 2 y 3.
- Las ventas de parcelas pueden permanecer abiertas durante toda la temporada.
- La venta de avatares se abre automáticamente al comenzar la fase 2 según el reloj on-chain de `SeasonManager`; no requiere una transacción de apertura ni intervención administrativa. El owner conserva la capacidad de pausar, deshabilitar o reanudar el módulo conforme a sus estados permitidos.
- Al llegar a `endTime`, se bloquean ataques y reclamos normales. ProductionEngine liquida hasta el segundo exacto de cierre, incluida la fracción final.
- La temporada siguiente no debe abrirse antes de que la liquidación, el snapshot, la raíz y el estado de premios de la anterior estén finalizados.

## 3. Parcelas, avatares y compras

- 18.000 parcelas totales:
  - IDs 1–16.500: inventario de venta.
  - IDs 16.501–18.000: reserva para premios especiales.
- Parcelas y avatares son soulbound: no se transfieren ni agregan entre wallets.
- La compra agrupada de parcelas acepta de 1 a 100 unidades en una sola operación atómica desde World App; no divide una solicitud en transacciones parciales.
- El contrato selecciona los IDs disponibles internamente, en orden determinista, y ejecuta selección, reserva, cobro, reparto y mint en una transacción atómica. El navegador no envía listas de IDs y no se promete aleatoriedad ni contigüidad.
- Los avatares se compran por unidad o en cantidad; cada avatar adicional amplía la capacidad de ataques por ronda. La ronda de seis horas no implica recompra automática del avatar.
- Precio inicial de parcela: 1 WLD.
- Precio inicial de avatar: 2,50 WLD.
- Ambos precios pueden configurarse por temporada antes del inicio y quedan congelados al comenzar.

## 4. Producción y progresión

### Producción base

| Nivel | CLY por parcela/hora |
|---:|---:|
| 1 | 1 |
| 2 | 2 |
| 3 | 4 |
| 4 | 8 |
| 5 | 16 |
| 6 | 32 |
| 7 | 64 |
| 8 | 128 |
| 9 | 256 |
| 10 | 512 |

- La producción base se duplica en cada nivel.
- Especialización minera: +2,5 puntos porcentuales por nivel, hasta +25% en nivel 10. La producción minera de nivel 10 es 640 CLY/h.
- Especialización defensiva: +1 punto porcentual de defensa por nivel, hasta +10% en nivel 10. La defensa máxima de una parcela defensiva de nivel 10 es 110%.
- Las especializaciones se eligen al mejorar de nivel 1 a 2 y no se cambian durante la temporada.

### Costos de mejora

| Subida | Costo común | Costo con especialización |
|---|---:|---:|
| 1→2 | 10 | 12,5 |
| 2→3 | 20 | 25 |
| 3→4 | 40 | 50 |
| 4→5 | 80 | 100 |
| 5→6 | 160 | 200 |
| 6→7 | 320 | 400 |
| 7→8 | 640 | 800 |
| 8→9 | 1.280 | 1.600 |
| 9→10 | 2.560 | 3.200 |
| **Total L1→L10** | **5.110** | **6.387,5** |

Las parcelas mineras y defensivas pagan 25% adicional sobre cada mejora. El recargo no se acumula ni se capitaliza.

### Cooldown individual de mejoras

- Cada parcela tiene su propio calendario de progresión. La primera mejora (L1→L2) puede ejecutarse **inmediatamente al inicio oficial de la temporada**, si el jugador dispone de CLY suficiente.
- Las ocho mejoras restantes (L2→L3 hasta L9→L10) requieren un cooldown individual de **6 horas** entre mejoras consecutivas. El nivel 10 se alcanza como mínimo a las **48 horas desde el inicio oficial de la temporada**.
- La preventa es exclusivamente comercial: aunque las parcelas se acuñen durante esos días, no se puede producir ni mejorar y ningún tiempo de preventa cuenta para los cooldowns.
- El cooldown es individual por parcela, no global por wallet: mejorar una parcela no bloquea las mejoras de las demás.
- El cooldown no puede evitarse ni acelerarse pagando más CLY.
- Este temporizador es independiente del cooldown de producción: cada parcela conserva su propio intervalo de **3 horas entre claims**.

### Reclamos

- Cada parcela tiene un cooldown de claim independiente de 3 horas: el primer reclamo queda habilitado 3 horas después de acuñar esa parcela; los siguientes, 3 horas después de su último claim exitoso.
- El jugador puede reclamar una parcela, todas las parcelas que ya sean elegibles (saltando las que sigan en cooldown) o un lote elegido de 1–100 parcelas elegibles en una sola transacción. El cooldown de una parcela no bloquea las demás.
- Se reclama producción completa en las fases 1 y 2. En Guerra total los reclamos de jugadores se pausan.
- La producción reclamada se acredita a la wallet y deja de estar expuesta a ataques.
- La producción que sigue acumulada sin reclamar en la parcela permanece expuesta a robo.
- El cierre liquida también los segundos parciales hasta `endTime`.

## 5. Combate

### Rondas y límites

- Rondas globales fijas de seis horas, hora de Argentina UTC−3: 22:00, 04:00, 10:00 y 16:00.
- Cada avatar habilita un intento por ronda.
- El total de intentos por wallet en cada ronda corresponde a la cantidad de avatares.
- Un mismo jugador solo puede atacar una parcela una vez por ronda. Jugadores distintos pueden atacar el mismo objetivo durante esa ronda.
- Se puede atacar sin poseer parcelas.
- Un ataque no puede dirigirse a una parcela propia ni a una parcela sin producción pendiente.
- El CLY disponible en la wallet se divide equitativamente entre todos los avatares del jugador. La fuerza se calcula por avatar a partir de ese saldo.
- El CLY usado para calcular fuerza no se bloquea, no se reserva y no se quema por atacar. Puede volver a usarse en ataques posteriores.
- Compras y transferencias entrantes pueden aportar saldo para fuerza, pero no generan elegibilidad.

### Umbrales de fuerza por avatar

| Fuerza base | CLY por avatar |
|---:|---:|
| 10% | 12,5 |
| 20% | 25 |
| 30% | 50 |
| 40% | 100 |
| 50% | 200 |
| 60% | 400 |
| 70% | 800 |
| 80% | 1.600 |
| 90% | 3.200 |
| 100% | 6.400 |

### Defensa

- La defensa se calcula automáticamente por nivel y especialización; no hay reserva defensiva ni asignación de CLY.
- Defensa base: 10 puntos porcentuales por nivel, hasta 100% en nivel 10.
- Especialización defensiva: +1 punto porcentual por nivel, hasta 110% en nivel 10.
- Las demás parcelas tienen tope de 100%.
- El empate favorece al defensor.

### Fórmula de robo

Sean:
- `P`: producción CLY pendiente y no reclamada en la parcela al momento del ataque.
- `A`: fuerza total de ataque.
- `D`: defensa total.

Si `A ≤ D`, el robo es cero. Si `A > D`:

`R = P × 0,50 × ((A − D) / A)`

El límite de 50% se aplica a cada ataque individual, no al conjunto de ataques de la ronda. Los ataques de wallets distintas se liquidan secuencialmente sobre el saldo actualizado. El robo se descuenta al defensor y se acredita al atacante en una operación atómica; no se crean tokens nuevos.

## 6. Consumibles

Contrato independiente `CombatConsumables` por temporada, vinculado al `CombatEngine` y al mismo `SeasonManager`.

### Escudo

- Precio de despliegue predeterminado: 0,05 WLD.
- Cada unidad activa un escudo de 3 horas para una parcela propia.
- Máximo dos activaciones por parcela y día calendario de Argentina.
- Un escudo activo impide ataques contra esa parcela durante su ventana.

### Potenciador de ataque

- Suma 25 puntos porcentuales fijos a la fuerza base del avatar; no es un 25% multiplicativo.
- Fuerza máxima con potenciador: 125%.
- Se consume al ejecutar el ataque, incluso si el defensor resiste y no hay botín.
- Precio inicial aprobado: 0,05 WLD por escudo y 0,05 WLD por potenciador; cada precio puede configurarse por temporada antes del inicio.

Los cuatro precios de la temporada (parcelas, avatares, escudos y potenciadores) se configuran en `SeasonManager` antes del inicio y quedan congelados al comenzar. El reparto de ventas es fijo e idéntico para parcelas, avatares y consumibles: 72,5/12,5/10/5; los contratos y scripts rechazan cualquier variante.

## 7. Elegibilidad, ranking y premios

### Elegibilidad

- La producción efectivamente reclamada y los robos válidos con botín positivo generan puntuación histórica.
- Comprar, recibir, vender, transferir o gastar CLY no crea ni reduce la puntuación histórica.
- El saldo actual de CLY de la wallet determina la fuerza de los ataques futuros; no se bloquea ni reserva CLY para atacar o defender.

### Ranking externo y Merkle

- El ranking final se calcula fuera de cadena mediante un indexador; la puntuación on-chain del token es la fuente de verdad.
- El indexador reconstruye candidatos desde eventos y consulta `rankingScoreOf`, `productionScoreOf`, `theftScoreOf`, `validTheftCountOf`, `lastScoreAccruedAt` y la posesión de al menos una parcela comprada en el bloque snapshot.
- La puntuación principal y las variables A/B se comparan a seis decimales; los balances ERC-20 conservan sus 18 decimales.
- La hoja Merkle liga `seasonId`, `snapshotBlock`, `account`, `rankingScore`, `rank` y `amount`.
- La raíz se publica y queda disponible inmediatamente para las tres verificaciones internas de administración: ranking, billeteras elegibles y cálculos. No existe espera pública obligatoria ni challenge automático on-chain; el claim se habilita manualmente cuando las tres verificaciones están en OK.
- El contrato valida el claim individual, pero no demuestra matemáticamente que el indexador incluyó a todos los participantes.

### Condición de cobro

- Para cobrar, el ganador debe poseer al menos una parcela comprada en esa temporada y disponer de CLY suficiente para quemar exactamente su puntuación final (18 decimales).
- No necesita conservar un saldo del snapshot ni los tokens originales: puede reunir CLY después del cierre. Comprar, vender, transferir o gastar CLY no modifica su puntuación histórica.
- El contrato valida la prueba Merkle, comprueba la puntuación on-chain, quema el importe exacto y paga WLD en la misma transacción.
- El plazo es de 30 días desde el timestamp de cierre. Después, los premios no reclamados pueden barrerse a administración.

### Distribución de premios: hasta 100 ganadores

- Puestos 1–10: 15%, 10%, 7%, 5%, 4%, 3,5%, 3%, 2,5%, 2% y 1,5%.
- Puestos 11–30: 1% por puesto.
- Puestos 31–50: 0,5% por puesto.
- Puestos 51–100: 0,33% por puesto.
- La suma de los 100 pesos es exactamente el 100% del pozo.
- Si hay menos de 100 ganadores, los pesos de las posiciones ocupadas se normalizan proporcionalmente para distribuir el pozo completo.
- Los residuos indivisibles de la unidad mínima de WLD se asignan de forma determinista a los puestos superiores.
- Los desempates se resuelven mediante puntuación A–D y orden técnico por wallet como último fallback; cada ganador recibe el premio de su posición definitiva.

## 8. Reparto de ventas y liquidez

Reparto contractual aprobado de ventas de parcelas, avatares y consumibles:

| Destino | Porcentaje |
|---|---:|
| Pozo de premios | 72,5% |
| Desarrollo y operación | 12,5% |
| Creador | 10% |
| Liquidez | 5% |

El 5% WLD de las ventas se destina al gestor de liquidez por temporada. Para las ventas de parcelas, ese porcentaje se acumula en tesorería y **no se incorpora al pool por cada compra individual**: se procesa un lote cada 10 parcelas vendidas. Con el precio inicial predeterminado de 1 WLD por parcela, cada 10 ventas representan 0,50 WLD de liquidez. Si una compra agrupada cruza varios umbrales, se realiza una sola transferencia agregada en esa misma transacción, sin generar transferencias separadas por cada lote. Al finalizar la preventa de tres días se procesa también todo el remanente, aunque no complete otro lote de 10 ventas; esta liquidación se activa mediante una llamada permissionless posterior al cierre de la ventana, no por ejecución autónoma del contrato. Los importes acumulados permanecen contabilizados y protegidos hasta su incorporación.

La tesorería de liquidez se abastece antes de la temporada mediante un **mint administrativo inicial, exclusivo para este destino y limitado a la cantidad aprobada para liquidez**. Esos CLY quedan en la tesorería del proyecto hasta que corresponda incorporarlos al pool. La contraparte CLY de cada lote sale de esa tesorería mediante transferencia; **no se hace mint por cada aporte ni por cada compra de CLY en el mercado**. Las compras de CLY por usuarios son swaps contra las reservas existentes del pool y no generan mint. El `SeasonLiquidityManager` no acuña tokens.

El umbral de 10 ventas es la regla de agrupación para las ventas de parcelas. Los aportes procedentes de otras categorías de ventas que compartan el gestor deben acumularse igualmente y no deben provocar una operación individual por venta; cualquier umbral específico adicional deberá configurarse sin alterar la regla aprobada para parcelas. El precio de referencia de 0,00005 WLD/CLY se utiliza para simulaciones y planificación; el importe de CLY de cada aporte se calcula según la proporción y el rango de liquidez vigentes al ejecutar el lote, con validaciones de precio y límites, no mediante un mint automático.

El gestor crea un único pool WLD/CLY sin Hook y acuña la primera posición v4 en una sola transacción atómica. La inicialización y siembra inicial pueden ejecutarse durante la preventa de tres días, antes del inicio oficial de la temporada, siempre que la ventana de ventas de parcelas esté abierta y ambos activos estén disponibles; no se exige que la temporada ya esté activa. Cada lote de WLD transferido desde las ventas queda bajo custodia del gestor; la incorporación efectiva a la posición v4 requiere que el owner/Safe invoque `increaseLiquidity` con parámetros calculados y validados para el precio y rango vigentes. No se inventan esos parámetros ni se ejecuta un top-up automático: el fee tier aprobado es 0,30% (`3000`) con tick spacing 60; el rango y la política de precios deben definirse y validarse antes de cada aporte. La posición NFT queda en custodia de `SeasonLiquidityManager`; solo el owner/Safe puede aumentar o reducir liquidez y cobrar comisiones mediante ese contrato. Esto permite agregar periódicamente los nuevos fondos de ventas sin perder el control de la posición. El pool solo existe y queda disponible para swaps después de que la inicialización y la creación de la posición hayan terminado correctamente. El gestor permite retirar únicamente los saldos residuales que no entraron en la posición, y solo después del cierre de la temporada. Mantiene la custodia del NFT de la posición mientras administra los aumentos, retiros parciales y cobro de comisiones.

La llamada de siembra requiere parámetros administrativos explícitos: precio inicial (`sqrtPriceX96`), rango de ticks, liquidez y límites máximos de ambos tokens. El fee tier y el tick spacing están fijados en **0,30% (`3000`) y 60**, respectivamente. El rango no está fijado por defecto y debe calcularse para el precio inicial y la liquidez aprobada. No se usa un precio objetivo automático ni un Hook.

El contrato ordena las monedas por dirección: `currency0` es la dirección menor y `currency1` la mayor. Por eso, `amount0Max` y `amount1Max` deben corresponder a ese orden, no asumir WLD primero. `sqrtPriceX96` representa la raíz cuadrada del precio de unidades crudas `currency1/currency0`, multiplicada por (2^{96}). El cálculo off-chain debe usar las direcciones y decimales reales de ambos ERC-20. La liquidez y los máximos deben calcularse para el rango elegido; si el precio inicial no cae estrictamente dentro del rango, la transacción se revierte. Los fondos no utilizados permanecen en el gestor.

La preparación de módulos admite desplegar el gestor cuando se proporcionan direcciones v4 que tengan código en esa red, y conecta las tres fuentes de WLD (parcelas, avatares y consumibles) a la misma tesorería. La documentación oficial de Uniswap publica contratos v4 para World Chain mainnet (chainId 480), pero no lista un despliegue oficial para World Chain Sepolia (4801); las direcciones de Ethereum Sepolia (11155111) no se deben reutilizar en World Chain Sepolia. Por tanto, la prueba de integración en 4801 necesita contratos v4 desplegados allí expresamente o se limita a mocks locales. Referencia de direcciones: https://developers.uniswap.org/docs/protocols/v4/deployments.

La fuente de CLY, el precio inicial, rango, capital objetivo y política de gestión de la posición siguen requiriendo configuración/decisión administrativa antes de una siembra real. El fee tier 0,30% (`3000`) y tick spacing 60 ya están aprobados.

## 9. Administración y automatización

- El owner inicia cada temporada y configura sus parámetros antes del inicio.
- La liquidación de producción y el cálculo del snapshot están diseñados para ejecutarse al cierre.
- El script `finalize-merkle-season.js` y el workflow programado de publicación Merkle ya están implementados, pero permanecen desactivados hasta configurar explícitamente la variable de habilitación, la clave operativa y la red.
- El indexador todavía no está alojado y `rankingApiUrl` sigue sin configurar.
- No crear servicios pagos ni desplegar Mainnet sin autorización expresa.

## 10. Estado de despliegue

- Existe un despliegue de prueba en World Chain Sepolia con MockWLD y ventas detenidas. Esta candidata no lo modifica.
- No hay despliegue Mainnet ni pool Uniswap financiado.
- PR #29 permanece sin fusionar. No se ha desplegado esta candidata ni se han enviado transacciones públicas.
- Falta validación end-to-end de World App/MiniKit, CI verde sobre el último commit y auditoría externa.
