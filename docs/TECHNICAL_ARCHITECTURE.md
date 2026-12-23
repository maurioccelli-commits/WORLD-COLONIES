# Arquitectura técnica propuesta — WORLD COLONIES

Este documento describe la arquitectura y el estado real de implementación del juego estacional. Los contratos implementados aún no están desplegados ni auditados. La versión de edificios, recursos y CLY común recuperada del repositorio histórico no satisface el nuevo diseño.

## Red y herramientas

- Red objetivo: World Chain (EVM).
- Entorno de pruebas: World Chain Sepolia.
- Lenguaje: Solidity.
- Framework de contratos: Hardhat, coherente con el proyecto recuperado; Foundry puede añadirse para fuzzing e invariantes si aporta cobertura adicional.
- Bibliotecas: OpenZeppelin, con versiones fijadas y revisadas.
- Frontend: TypeScript, viem y wagmi; interfaz responsive priorizando Android.
- Backend/indexador: auxiliar y reconstruible desde eventos. No decide propiedad, producción, ataques, ranking ni premios.

## Módulos on-chain propuestos

1. **LandNFT**: representa hasta 18.000 parcelas como NFT soulbound; registra la wallet propietaria y el timestamp de acuñación. No permite transferencias, aprobaciones ni burn.
2. **LandSale**: vende parcelas contra WLD real, controla inventario y registra pagos. El precio y calendario de venta son parámetros pendientes.
3. **SeasonManager**: crea temporadas, registra token asociado, inicio, cierre y parámetros inmutables o versionados.
4. **SeasonToken**: despliega un ERC-20 distinto por temporada. Además del saldo comercial, mantiene contabilidad de saldo elegible para competición.

La duración inicial de cada temporada será de **15 días exactos (360 horas)**. El cierre se fija al crearla (`endTime = startTime + 360 hours`) y no puede modificarse. Las temporadas se programan secuencialmente, sin solapamiento.
5. **ProductionEngine**: calcula la producción fija por parcela con checkpoints de tiempo y permite reclamar la producción acumulada con intervalo horario.
6. **CombatEngine**: consume los intentos de ataque, calcula fuerza y defensa automáticas, resuelve éxito/fallo y liquida el robo en una sola operación.
7. **EligibilityLedger** (integrado en SeasonToken o separado): registra elegibilidad de tokens obtenidos por producción y robo; no acredita compras de DEX ni transferencias externas.
8. **SeasonSnapshot / Ranking**: congela el estado competitivo correspondiente al timestamp de cierre, ordena saldos elegibles y registra empates.
9. **PrizeVault**: custodia el pozo y permite reclamar los premios según el ranking final.
10. **DEX liquidity deployment**: crea/configura el pool del token de temporada contra WLD en Uniswap. La posición de liquidez de la tesorería y las posiciones comunitarias se contabilizan separadas del pozo.

La separación final debe reducir privilegios administrativos, evitar acoplamientos circulares y permitir pruebas aisladas de producción, combate y ranking.

## Token y procedencia

El ERC-20 de cada temporada será fungible y negociable. El ranking no puede utilizar su balance bruto como puntuación porque ese balance puede incluir tokens comprados en Uniswap.

El contrato debe mantener un saldo elegible por wallet:
- La producción reclamada acredita saldo elegible. SeasonToken.mintEligibleForProduction permite liquidar después del cierre solo a un módulo minter autorizado; ProductionEngine limita el cálculo a endTime.
- Un robo exitoso mueve la misma cantidad elegible del defensor al atacante.
- Las compras desde Uniswap y transferencias entrantes no acreditan elegibilidad.
- Las salidas ordinarias consumen primero el saldo elegible del emisor; el receptor recibe tokens no elegibles. La única excepción es el movimiento interno autorizado por el módulo de combate tras un robo válido.
- La instantánea utiliza saldo elegible conservado en la wallet al cierre, no el total comercial.

Se deben probar swaps, transferencias, compras, ventas, robos y mezclas de saldos para impedir que una unidad no elegible se convierta en elegible o que una unidad elegible se contabilice dos veces.

## Producción por parcela

- Cada parcela produce una tasa fija del token de su temporada.
- La producción se calcula mediante timestamps de bloque y checkpoints; no requiere una transacción por segundo.
- El jugador puede retirar la producción acumulada cuando se cumpla la regla horaria.
- Las parcelas son soulbound: su titular no cambia y no existe liquidación por transferencia.
- El NFT registra mintedAt; la producción comienza en el mayor valor entre mintedAt y seasonStart.
- Durante la temporada, ProductionEngine acumula horas completas y conserva los segundos restantes. En el cierre, liquida proporcionalmente la fracción final de hora hasta endTime.
- La producción se limita a seasonEnd. Un reclamo posterior al cierre puede liquidar las horas completas acumuladas hasta ese límite, sin producir tiempo adicional.
- Cada reclamo permite hasta 50 parcelas del mismo propietario; el contrato verifica ownerOf de cada una.
- La tasa se fija al desplegar el motor y se expresa en unidades mínimas del token por parcela/hora. La tasa concreta sigue pendiente de balance económico.

## Combate

- La fuerza ofensiva deriva automáticamente del saldo elegible del atacante.
- La defensa deriva del saldo elegible del defensor y se divide equitativamente entre sus parcelas.
- El ataque exitoso roba una fracción de los tokens acumulados de la parcela objetivo, usando la fuerza ofensiva acordada; un fallo roba cero.
- Cinco intentos por jugador en cada período de seis horas; fallos consumen intento y los no utilizados no se acumulan.
- El contador usa ventanas alineadas a UTC de seis horas: cinco intentos por wallet y un ataque por objetivo por ventana. Los intentos válidos consumen intento aunque la fuerza no supere la defensa.
- `CombatEngine` resuelve los ataques de forma síncrona y determinista; no utiliza proveedor RNG, callback, probabilidad ni tasa fija de robo.
- La fuerza ofensiva usa el saldo total `balanceOf(attacker)` dividido por el número verificable de NFT soulbound de combate de esa wallet. La fuerza defensiva usa `balanceOf(defender)` dividido por sus parcelas soulbound. Los tokens comprados, ganados o recibidos cuentan para fuerza; la elegibilidad se conserva separada para ranking/premios.
- El atacante necesita al menos un avatar, pero no necesita poseer parcelas. `CombatAvatarNFT.avatarCountOf(wallet)` es la fuente on-chain del divisor ofensivo.
- Antes de liquidar, el motor toma la instantánea de ambas fuerzas y consulta la producción disponible del objetivo. La producción pendiente se liquida al defensor y se aplica `R = P × 0.50 × ((F_A − F_D) / F_A)` solo si `F_A > F_D`; de lo contrario el botín es cero.
- La liquidación bloquea la elegibilidad recién acreditada, mueve exactamente el botín al atacante y libera el remanente al defensor dentro de la misma transacción. No hay mint adicional ni duplicación de elegibilidad.
- Los contratos `CombatAvatarNFT`, `CombatAvatarSale` y el `CombatEngine` determinista ya compilan y tienen pruebas unitarias en CI. Deben completarse pruebas de estrés, revisión de seguridad y auditoría antes de despliegue.
- Deben evaluarse ataques coordinados, autocombate entre wallets relacionadas, ataques a una misma acumulación y transacciones concurrentes.

## Snapshot y ranking de temporada

El requisito funcional es una instantánea en el segundo exacto de finalización. No basta con que un operador ejecute un script y lea los balances más tarde.

La primera versión de RankingEngine ya está implementada con un heap máximo indexado, conectado a los cambios de elegibilidad de SeasonToken. El heap no impone un máximo de wallets basado en el número de parcelas y permite actualizar puntuaciones en O(log N); tras el cierre extrae las 30 posiciones configuradas en O(30 log N); la aplicación de empates y premios se integra en PrizeVault. El observador se configura antes del inicio y deja de actualizarse al alcanzar endTime.

Arquitectura:
- El contrato conoce el timestamp final de antemano.
- Todas las operaciones competitivas validan que la temporada siga activa según block.timestamp.
- SeasonToken mantiene checkpoints históricos de saldo elegible por wallet, o utiliza un mecanismo equivalente de snapshot histórico.
- Después del timestamp final no se permiten operaciones que modifiquen la elegibilidad de esa temporada.
- La función de finalización puede ejecutarse después por cualquier cuenta, pero debe consultar/materializar el estado del bloque de cierre, no los balances actuales posteriores.
- El tratamiento de producción pendiente se define con el timestamp final, evitando que el orden de transacciones posteriores cambie el ranking.
- El ranking y la raíz/registro de resultados deben ser auditables. El método de ordenamiento y el coste de gas para hasta 18.000 parcelas y una cantidad potencialmente grande de wallets deben probarse; puede requerirse una arquitectura de snapshot por lotes o un registro acumulativo verificable.

La solución final debe contemplar límites de gas y no asumir que un único bucle on-chain sobre todos los jugadores será viable.

## Uniswap y tesorería

- Un token diferente por temporada y un pool contra WLD real.
- La elección entre Uniswap v2/v3/v4 debe validarse para World Chain, según contratos oficiales desplegados, liquidez, comisiones, coste de integración y mantenimiento.
- La tesorería puede aportar liquidez propia y recibir comisiones conforme a las reglas del pool.
- Los fondos del pozo de premios no se mezclan con la liquidez.
- El pool no es fuente de elegibilidad competitiva: comprar no da puntos; vender tokens elegibles reduce lo conservado.
- La comisión efectiva y los ingresos de la tesorería dependen del volumen, la liquidez activa y el diseño del pool; no son ingresos garantizados.

## Diseño detallado de contratos

La especificación de responsabilidades por contrato, flujos de compra, contabilidad elegible, ranking top 30, cierre temporal, tesorerías, seguridad e invariantes se encuentra en [ONCHAIN_CONTRACT_DESIGN.md](ONCHAIN_CONTRACT_DESIGN.md). Ese documento es la referencia para implementar los contratos estacionales.

## Parámetros pendientes de balance

- Tasas, inicio programado y parámetros de cada temporada; la duración inicial es fija en 15 días (360 horas).
- Precio de parcela, lotes y distribución de las 18.000 parcelas.
- Producción por parcela, suministro y emisión total de cada token.
- Intervalo exacto de retiro y límite de acumulación.
- Fórmula de fuerza ofensiva y límites.
- Fórmula de defensa por parcela y tratamiento de redondeos.
- Comparación determinista de fuerzas, cálculo de botín y protecciones (sin RNG).
- Regla de consumo de procedencia en saldos fungibles mezclados.
- Alineación temporal de períodos de seis horas.
- Precio inicial, distribución de tokens y liquidez inicial del pool.
- Codificar y verificar la tabla proporcional aprobada de 30 puestos y la regla de empates acordada; verificar también el plazo y tratamiento de premios no reclamados.
- Mecanismo de snapshot escalable para el número de participantes.
- Seguridad, pausas de emergencia acotadas y gobernanza de parámetros entre temporadas.

## Requisitos de seguridad y pruebas

- Tests unitarios, fuzzing e invariantes.
- Invariante de robo: lo descontado al defensor debe ser exactamente igual a lo acreditado al atacante.
- Invariante de procedencia: compras y transferencias entrantes no aumentan saldo elegible.
- Invariante de ranking: el snapshot refleja únicamente saldo elegible histórico al cierre.
- Invariante de producción: una misma unidad no puede reclamarse o robarse dos veces.
- Invariante de límites: no más de cinco ataques por período de seis horas por jugador.
- Pruebas de frontera en el segundo exacto de cierre.
- Pruebas de estrés con 18.000 parcelas y múltiples wallets.
- Despliegue de prueba en World Chain Sepolia, verificación de contratos y revisión independiente antes de mainnet.
- No usar WLD real ni desplegar en mainnet antes de completar implementación, pruebas económicas y auditoría.


## Estado de implementación: ProductionEngine

La primera versión de ProductionEngine.sol está implementada junto con el timestamp de acuñación en SeasonalLandNFT y la liquidación post-cierre en SeasonToken.

- Una parcela empieza a producir en max(mintedAt, seasonStart).
- Se contabilizan únicamente horas completas; el remanente de segundos no se pierde.
- La tasa es inmutable por instancia del motor y se expresa en unidades mínimas del ERC-20.
- El propietario debe reclamar sus propias parcelas; los reclamos por lotes están limitados a 50 IDs.
- El cálculo se corta en endTime; reclamar después no añade producción posterior.
- La liquidación posterior al cierre requiere que el motor esté autorizado como minter. Ese permiso debe configurarse antes del inicio y no concederse a módulos no revisados.
- No hay capacidad acumulable máxima todavía. La tasa concreta y el suministro esperado deben definirse mediante simulación económica antes del despliegue.

La implementación inicial tiene pruebas unitarias escritas, pero su ejecución en CI todavía debe verificarse. No debe considerarse auditada ni lista para mainnet.


## Estado de CombatEngine

La primera versión contractual existe en `contracts/contracts/seasonal/CombatEngine.sol`, pero es una implementación provisional: usa RNG asíncrono y `stealBps`, normaliza también la fuerza atacante por parcelas y exige que el atacante posea una parcela. Esos comportamientos contradicen el diseño vigente y no deben usarse como regla. La regla económica aprobada compara directamente la fuerza ofensiva por avatar con la fuerza defensiva por parcela y calcula el botín con la fórmula determinista; no necesita RNG. Antes de integrar la fuerza ofensiva falta crear una fuente on-chain verificable del número de avatares de combate por wallet. El contrato actual no está listo para despliegue como combate definitivo.


## Estado de RankingEngine

El contrato `RankingEngine.sol` y las pruebas unitarias iniciales están incorporados. La conexión de SeasonToken notifica cambios de saldo elegible; los saldos recibidos por transferencias ordinarias no elevan puntuación. La finalización está configurada para 30 posiciones; la extracción del heap no recorre el universo completo. La aplicación económica de los empates y la tabla de reparto proporcional deben integrarse en PrizeVault.

Quedan pendientes: implementar la regla de empates ya acordada en la asignación de premios, transcribir la tabla proporcional exacta de 30 puestos, probar con más de 18.000 wallets simuladas, medir gas y completar pruebas integrales de PrizeVault. No está desplegado ni auditado.


## Regla aprobada de cálculo de botín

El resultado económico del ataque compara directamente fuerza ofensiva y defensiva. Sobre la producción disponible `P` en el instante del ataque, el botín es `R = P × 0.50 × ((F_A − F_D) / F_A)`, únicamente si `F_A > F_D`; en caso contrario `R = 0`. El máximo es 50%. Se conserva precisión decimal/punto fijo durante toda la comparación y el cálculo; solo al final se redondea hacia abajo a la unidad mínima del token. No existe un límite acumulado global por parcela: cada atacante puede atacar cada objetivo una vez por período, además del límite general de intentos. La transferencia de botín debe descontar y acreditar exactamente la misma cantidad. Esta regla prevalece sobre fórmulas provisionales de robo o probabilidad de éxito anteriores; consultar `SEASONAL_GAMEPLAY_SPEC.md`.


## Actualización vigente — ranking y actividad LIVE (23-12-2026)

La implementación actual difiere de las secciones históricas que describen ranking únicamente al cierre, combate con RNG o un proveedor asíncrono. Esas referencias son obsoletas.

- RankingEngine mantiene el heap máximo indexado y expone topEntries(limit), una vista de solo lectura que obtiene las mejores entradas mediante una frontera de nodos del heap. Su coste depende de limit (máximo configurado de 30), no del número total de wallets. La lectura no modifica el heap ni finaliza la temporada.
- El cliente web consulta topEntries(30) cada 15 segundos. El objetivo de frescura es un retraso inferior a aproximadamente un minuto, condicionado por disponibilidad RPC y confirmación de bloques.
- CombatEngine es síncrono y determinista. Cada ataque válido emite AttackResolved con las direcciones de atacante/defensor, parcela, producción disponible, fuerzas y cantidad robada.
- La pantalla del mundo consulta eventos AttackResolved confirmados. Presenta direcciones completas de billetera, no nombres de usuario. Si stolenAmount es mayor que cero muestra la cantidad exacta de CLY; si es cero muestra que el ataque falló.
- El feed no representa solicitudes pendientes ni simula resultados. La fuente de verdad es el evento de la transacción confirmada.
- La web es un sitio estático de vista previa en Render y no despliega contratos ni activa ventas.

## Riesgo de escalabilidad pendiente antes de producción

La finalización económica ya está paginada: RankingEngine.finalize()/continueFinalization() procesa hasta 100 entradas por llamada, y PrizeVault.finalizeSeason()/processSeasonFinalization() procesa hasta 100 pasos de descubrimiento/asignación por llamada. Los grupos empatados pueden extenderse más allá de la posición 30 y se procesan completos en múltiples transacciones, sin imponer un máximo artificial de wallets. La suite incluye una prueba de 105 wallets empatadas. Sigue pendiente validar gas de lotes y empates mucho mayores en World Chain, además de auditoría independiente; por ello no se considera listo para producción.


### Interfaz de combate y visibilidad pública

- El feed LIVE de ataques vive en la pantalla general del mundo, fuera del panel de parcela seleccionada, y es visible para todos los visitantes. Muestra wallet atacante, wallet defensora y resultado on-chain (importe robado en CLY o fallo); se actualiza por polling público.
- El panel lateral de parcela seleccionada solo muestra los datos de esa parcela y el resultado de la acción propia. El botón de ataque aparece únicamente cuando la parcela tiene producción disponible, no pertenece al jugador, el combate está en fase activa y quedan intentos. No se muestra el feed global en ese panel.
- Al confirmar una transacción, la web lee el evento `AttackResolved` del recibo y muestra en ese panel si el ataque tuvo éxito y cuánto CLY se robó, o si falló. Un rechazo/revertimiento se informa como ataque no ejecutado, no como un resultado on-chain.

- Para una parcela desocupada, el panel lateral oculta los detalles y muestra únicamente el botón de compra cuando la venta está activa y la billetera está conectada. Si la venta está pausada/no iniciada, no aparece una acción de compra. Para parcelas ocupadas se muestran los datos de esa parcela y, si corresponde, el botón de ataque.
