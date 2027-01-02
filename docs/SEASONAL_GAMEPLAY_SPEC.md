# Especificación canónica de juego por temporadas — WORLD COLONIES

**Estado:** especificación funcional vigente para la candidata actual. Esta especificación reemplaza las reglas históricas contradictorias de versiones anteriores; no autoriza merge ni despliegue.

## 1. Principios

- Juego exclusivo de World App sobre World Chain.
- Una temporada tiene su propio SeasonToken, colección de parcelas y colección de avatares.
- Parcelas y avatares son NFT soulbound.
- No se usa VRF, oráculo ni aleatoriedad paga para seleccionar parcelas o resolver combate.
- World ID es opcional y no otorga ventajas.
- Las temporadas no se superponen. La nueva temporada se abre después de la liquidación y finalización de premios de la anterior.

## 2. Temporada y fases

- Duración y duración de preventa elegidas por la administración al crear cada temporada; no existen valores predeterminados. La interfaz gráfica publica esos períodos y todos los precios configurados para esa temporada.
- Tres fases de igual duración:
  1. Producción.
  2. Producción y ataques.
  3. Guerra total.
- Cada una de las tres fases dura exactamente un tercio de la duración configurada para esa temporada.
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
- Precio de parcela: parámetro configurable de cada temporada, publicado en la interfaz gráfica al crearla.
- Precio de avatar: parámetro configurable de cada temporada, publicado en la interfaz gráfica al crearla.
- Ambos precios pueden configurarse por temporada antes del inicio y quedan congelados al comenzar.

## 4. Producción y progresión

### Producción base

| Nivel | token de temporada por parcela/hora |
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
- Especialización minera: +2,5 puntos porcentuales por nivel, hasta +25% en nivel 10. La producción minera de nivel 10 es 640 token de temporada/h.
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

- Cada parcela tiene su propio calendario de progresión. La primera mejora (L1→L2) puede ejecutarse **inmediatamente al inicio oficial de la temporada**, si el jugador dispone de token de temporada suficiente.
- Las ocho mejoras restantes (L2→L3 hasta L9→L10) requieren un cooldown individual de **6 horas** entre mejoras consecutivas. El nivel 10 se alcanza como mínimo a las **48 horas desde el inicio oficial de la temporada**.
- La preventa es exclusivamente comercial: aunque las parcelas se acuñen durante esos días, no se puede producir ni mejorar y ningún tiempo de preventa cuenta para los cooldowns.
- El cooldown es individual por parcela, no global por wallet: mejorar una parcela no bloquea las mejoras de las demás.
- El cooldown no puede evitarse ni acelerarse pagando más token de temporada.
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
- El token de temporada disponible en la wallet se divide equitativamente entre todos los avatares del jugador. La fuerza se calcula por avatar a partir de ese saldo.
- El token de temporada usado para calcular fuerza no se bloquea, no se reserva y no se quema por atacar. Puede volver a usarse en ataques posteriores.
- Compras y transferencias entrantes pueden aportar saldo para fuerza, pero no generan elegibilidad.

### Umbrales de fuerza por avatar

| Fuerza base | token de temporada por avatar |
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

- La defensa se calcula automáticamente por nivel y especialización; no hay reserva defensiva ni asignación de token de temporada.
- Defensa base: 10 puntos porcentuales por nivel, hasta 100% en nivel 10.
- Especialización defensiva: +1 punto porcentual por nivel, hasta 110% en nivel 10.
- Las demás parcelas tienen tope de 100%.
- El empate favorece al defensor.

### Fórmula de robo

Sean:
- `P`: producción token de temporada pendiente y no reclamada en la parcela al momento del ataque.
- `A`: fuerza total de ataque.
- `D`: defensa total.

Si `A ≤ D`, el robo es cero. Si `A > D`:

`R = P × 0,50 × ((A − D) / A)`

El límite de 50% se aplica a cada ataque individual, no al conjunto de ataques de la ronda. Los ataques de wallets distintas se liquidan secuencialmente sobre el saldo actualizado. El robo se descuenta al defensor y se acredita al atacante en una operación atómica; no se crean tokens nuevos.

## 6. Consumibles

Contrato independiente `CombatConsumables` por temporada, vinculado al `CombatEngine` y al mismo `SeasonManager`.

### Escudo

- Precio: parámetro configurable de cada temporada, publicado en la interfaz gráfica al crearla.
- Cada unidad activa un escudo de 3 horas para una parcela propia.
- Máximo dos activaciones por parcela y día calendario de Argentina.
- Un escudo activo impide ataques contra esa parcela durante su ventana.

### Potenciador de ataque

- Suma 25 puntos porcentuales fijos a la fuerza base del avatar; no es un 25% multiplicativo.
- Fuerza máxima con potenciador: 125%.
- Se consume al ejecutar el ataque, incluso si el defensor resiste y no hay botín.
- Los precios de escudos y potenciadores se configuran por temporada y se publican en la interfaz gráfica al crearla; no hay un precio inmutable del protocolo.

Los cuatro precios de la temporada (parcelas, avatares, escudos y potenciadores) se configuran en `SeasonManager` antes del inicio y quedan congelados al comenzar. Todos los ingresos de la DApp siguen una única distribución fija de 72,5/12,5/10/5, sin variantes por tipo de producto; los contratos y scripts rechazan cualquier otra configuración.

## 7. Elegibilidad, ranking y premios

### Elegibilidad

- La producción efectivamente reclamada y los robos válidos con botín positivo generan puntuación histórica.
- Comprar, recibir, vender, transferir o gastar token de temporada no crea ni reduce la puntuación histórica.
- El saldo actual de token de temporada de la wallet determina la fuerza de los ataques futuros; no se bloquea ni reserva token de temporada para atacar o defender.

### Ranking externo y Merkle

- El ranking final se calcula fuera de cadena mediante un indexador; la puntuación on-chain del token es la fuente de verdad.
- El indexador reconstruye candidatos desde eventos y consulta `rankingScoreOf`, `productionScoreOf`, `theftScoreOf`, `validTheftCountOf`, `lastScoreAccruedAt` y la posesión de al menos una parcela comprada en el bloque snapshot.
- La puntuación principal y las variables A/B se comparan a seis decimales; los balances ERC-20 conservan sus 18 decimales.
- La hoja Merkle liga `seasonId`, `snapshotBlock`, `account`, `rankingScore`, `rank` y `amount`.
- La raíz se publica automáticamente tras reconstruir el ranking externo. No existe espera de 24 horas: la administración ejecuta las tres verificaciones independientes y, cuando están aprobadas, activa manualmente los claims.
- El contrato valida el claim individual, pero no demuestra matemáticamente que el indexador incluyó a todos los participantes.

### Condición de cobro

- Para cobrar, el ganador debe poseer al menos una parcela comprada en esa temporada y disponer de token de temporada suficiente para quemar exactamente su puntuación final (18 decimales).
- No necesita conservar un saldo del snapshot ni los tokens originales: puede reunir token de temporada después del cierre. Comprar, vender, transferir o gastar token de temporada no modifica su puntuación histórica.
- El contrato valida la prueba Merkle, comprueba la puntuación on-chain, quema el importe exacto y paga WLD en la misma transacción.
- El plazo es de 30 días desde el timestamp de activación manual de los claims por la administración. Después, los premios no reclamados pueden barrerse a administración.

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

Reparto contractual único para todos los ingresos comerciales de la DApp —parcelas, avatares, escudos, potenciadores y cualquier otro artículo—:

| Destino | Porcentaje |
|---|---:|
| Pozo de premios | 72,5% |
| Desarrollo y operación | 12,5% |
| Creador | 10% |
| Liquidez | 5% |

El 5% WLD de todas las categorías se dirige al `SeasonLiquidityManager`. Los módulos de venta registran en el mismo contrato las unidades vendidas y el WLD de liquidez de forma atómica. Un contador global por temporada suma parcelas, avatares y consumibles: cada 10 unidades genera un lote de aporte LP. Si una compra agrupada cruza varios umbrales, se procesa el lote agregado en una única operación. El conteo comienza con la apertura de la preventa y continúa durante toda la temporada hasta el segundo exacto del snapshot final. El cierre de preventa no reinicia el contador ni procesa remanentes; el remanente menor a 10 solo se trata en el cierre definitivo de temporada.

La inicialización de cada pool WLD/token de temporada y la primera posición LP requieren conjuntamente **1 WLD + 20.000 tokens de esa temporada**. La proporción de ambos activos establece el precio de apertura; no fija ni garantiza el precio de mercado posterior. El rango de ticks de la posición inicial es una configuración explícita por temporada (`INITIAL_POOL_TICK_LOWER`/`INITIAL_POOL_TICK_UPPER`), distinta del rango secundario aprobado. El WLD inicial debe estar provisionado explícitamente en `SeasonLiquidityManager`; el script de despliegue no transfiere WLD desde el deployer ni inicializa el pool automáticamente. La bandera `SEED_INITIAL_POOL` permanece desactivada por defecto. La reserva de tesorería tiene un cupo máximo de 20.000.000 de tokens por temporada; los 20.000 tokens del seed inicial salen de ese saldo y no se suman como una reserva adicional.

El pool se crea con `SeasonLiquidityHook` incluido en `PoolKey`. El Hook se despliega mediante CREATE2 con los permisos exactos de Uniswap v4 y lleva la contabilidad del inventario del token de temporada mediante callbacks de alta/baja de liquidez, swaps y donaciones. Revierte atómicamente cualquier swap o retiro que reduzca el inventario por debajo de `SEASON_TOKEN_MIN_POOL_RESERVE`. Ese mínimo es un parámetro explícito por temporada: no se presume un umbral económico ni se fija un precio de token.

Los aportes secundarios automáticos usan una NFT de posición distinta de la posición inicial, en fee tier 0,30% (`3000`), tick spacing 60 y rango `-887220` a `+887220`. El gestor consulta el precio vigente del pool on-chain mediante `StateLibrary`, calcula las cantidades emparejadas con los saldos disponibles y no ejecuta swaps. El WLD que no puede emparejarse queda contabilizado como pendiente para un reintento posterior. El gestor mantiene la custodia de ambas NFT y ofrece operaciones separadas para aumentar, retirar liquidez y cobrar comisiones de cada posición; el Hook impide que los retiros rompan el mínimo de inventario.

La duración de la preventa se establece por temporada desde el panel de administración y se registra on-chain. No existe un valor predeterminado de tres días ni de otra duración fija. La ventana se calcula antes del inicio de temporada y `SeasonManager` rechaza configuraciones que comiencen en el pasado o se solapen con la temporada anterior.

El contador global y el procesamiento de lotes no dependen del cierre de la preventa. El `ProductionEngine` finaliza las ventas en el snapshot exacto de temporada y liquida el remanente una sola vez. Las transferencias ERC-20 ordinarias permanecen habilitadas; la regulación del Hook limita el inventario del pool, no congela el token ni fija su precio.

La integración debe validarse con las interfaces oficiales de Uniswap v4 y con un fork local de World Chain Mainnet. No se considera lista para producción hasta que pasen las pruebas unitarias del Hook, el smoke test real con `PoolManager`/`PositionManager` y todos los checks de CI. No crear servicios pagos ni desplegar Mainnet sin autorización expresa.

## 9. Administración y automatización

- El owner inicia cada temporada y configura sus parámetros antes del inicio.
- La liquidación de producción y el cálculo del snapshot están diseñados para ejecutarse al cierre.
- El script `finalize-merkle-season.js` y el workflow programado de publicación Merkle ya están implementados, pero permanecen desactivados hasta configurar explícitamente la variable de habilitación, la clave operativa y la red.
- El indexador todavía no está alojado y `rankingApiUrl` sigue sin configurar.
- No crear servicios pagos ni desplegar Mainnet sin autorización expresa.

## 10. Estado de despliegue

- No hay despliegue Mainnet ni pool Uniswap financiado.
- Las referencias a PR anteriores se omiten; el estado vigente de integración se documenta en el registro actual del proyecto.
- Falta validación end-to-end de World App/MiniKit, CI verde sobre el último commit y auditoría externa.
