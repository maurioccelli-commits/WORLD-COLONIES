# Arquitectura técnica propuesta — WORLD COLONIES

Este documento describe la arquitectura y el estado real de implementación del juego estacional. Los contratos implementados aún no están desplegados ni auditados. La versión de edificios, recursos y CLY común recuperada del repositorio histórico no satisface el nuevo diseño.

## Red y herramientas

- Red objetivo: World Chain (EVM).
- Entorno de pruebas: World Chain Sepolia.
- Lenguaje: Solidity.
- Framework de contratos: Hardhat, coherente con el proyecto recuperado; Foundry puede añadirse para fuzzing e invariantes si aporta cobertura adicional.
- Bibliotecas: OpenZeppelin, con versiones fijadas y revisadas.
- Frontend: cliente web estático HTML/CSS/JavaScript con ethers v6; interfaz responsive priorizando Android.
- Backend/indexador: auxiliar y reconstruible desde eventos. No decide propiedad, producción, ataques, ranking ni premios.

## Módulos on-chain propuestos

1. **LandNFT**: representa hasta 18.000 parcelas como NFT soulbound; registra la wallet propietaria y el timestamp de acuñación. No permite transferencias, aprobaciones ni burn.
2. **LandSale**: vende parcelas contra WLD real, controla inventario y registra pagos. El precio aprobado es 1 WLD por parcela; la venta abre durante la preventa y los cinco días de Preparación.
3. **SeasonManager**: crea temporadas, registra token asociado, inicio, cierre y parámetros inmutables o versionados.
4. **SeasonToken**: despliega un ERC-20 distinto por temporada. Además del saldo comercial, mantiene contabilidad de saldo elegible para competición.

Cada temporada tiene una preventa de 72 horas (`saleOpenTime = startTime - 72 hours`) y una fase productiva de **15 días exactos (360 horas)** (`endTime = startTime + 360 hours`). Preparación: 5 días con producción y reclamos, sin ataques; Conflicto: 5 días con producción, reclamos y ataques; Guerra Total: 5 días con producción y ataques, sin reclamos. El cierre es inmutable. La preventa siguiente solo puede comenzar después del cierre completo de la temporada anterior y de la pausa de preparación.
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

- Cada avatar comprado en WLD habilita un ataque y se consume al utilizarlo; no existe límite de compra.
- La primera ofensiva inicia una ventana móvil de seis horas; los avatares no utilizados expiran al terminarla.
- El atacante no necesita poseer parcelas. Cada ataque se resuelve inmediatamente y una wallet solo puede atacar una misma parcela una vez por ventana.
- La fuerza ofensiva se calcula con la reserva de ataque bloqueada durante seis horas; la fuerza por ataque se elige de la reserva y usa la misma escala por nivel que la defensa (10/20/40/80/160 tokens para 100%). Atacar no consume tokens.
- La defensa se asigna por parcela y queda bloqueada seis horas; 10/20/40/80/160 tokens respaldan 100% de defensa base según nivel.
- El combate es determinista: el empate favorece al defensor. El botín es `R = P × 0.50 × (FA − FD) / FA` cuando `FA > FD`; no se crea suministro nuevo.
- El botín se transfiere desde producción pendiente ya liquidada; la compra de tokens no genera elegibilidad, mientras que el botín válido sí.
- Deben probarse ataques coordinados, autocombate entre wallets relacionadas, ataques sucesivos a una misma acumulación y transacciones concurrentes.

## Snapshot y ranking de temporada

El requisito funcional es una instantánea en el segundo exacto de finalización. No basta con que un operador ejecute un script y lea los balances más tarde.

La primera versión de RankingEngine ya está implementada con un heap máximo indexado, conectado a los cambios de elegibilidad de SeasonToken. El heap mantiene hasta 18.000 wallets y permite actualizar puntuaciones en O(log N); tras el cierre extrae hasta 30 ganadores en O(30 log N). El observador se configura antes del inicio y deja de actualizarse al alcanzar endTime.

Arquitectura:
- El contrato conoce el timestamp final de antemano.
- Todas las operaciones competitivas validan que la temporada siga activa según gameTimestamp() de SeasonManager y el estado de pausa global.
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

- Tasas, inicio programado y parámetros de cada temporada; la duración productiva es fija en 15 días (360 horas), precedida por 72 horas de preventa.
- Precio de parcela, lotes y distribución de las 18.000 parcelas.
- Producción por parcela, suministro y emisión total de cada token.
- Intervalo exacto de retiro y límite de acumulación.
- Fórmula de fuerza ofensiva y límites.
- Fórmula de defensa por parcela y tratamiento de redondeos.
- Fuerza de ataque, fuerza defensiva, escudos, especializaciones y límites de ventana.
- Regla de consumo de procedencia en saldos fungibles mezclados.
- Alineación temporal de períodos de seis horas.
- Precio inicial, distribución de tokens y liquidez inicial del pool.
- Porcentajes del pozo, cantidad de ganadores, desempates y reclamos.
- Mecanismo de snapshot escalable para el número de participantes.
- Seguridad, pausas de emergencia acotadas y gobernanza de parámetros entre temporadas.

## Requisitos de seguridad y pruebas

- Tests unitarios, fuzzing e invariantes.
- Invariante de robo: lo descontado al defensor debe ser exactamente igual a lo acreditado al atacante.
- Invariante de procedencia: compras y transferencias entrantes no aumentan saldo elegible.
- Invariante de ranking: el snapshot refleja únicamente saldo elegible histórico al cierre.
- Invariante de producción: una misma unidad no puede reclamarse o robarse dos veces.
- Invariante de límites: cada ataque consume un avatar; no hay límite fijo de avatares ni de número de ataques por ventana, y una wallet solo puede atacar cada parcela una vez por ventana de seis horas.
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

El motor `CombatEngine.sol` resuelve cada ataque de forma determinista e inmediata. `AvatarShop.sol` vende derechos de ataque en WLD sin límite de compra; cada avatar se consume al atacar y los derechos no usados expiran seis horas después del primer ataque. La fuerza se respalda con tokens del juego bloqueados durante la ventana, sin consumirlos. El atacante no necesita poseer parcelas. El botín se transfiere desde producción pendiente ya liquidada, sin emisión adicional.


## Estado de RankingEngine

El contrato `RankingEngine.sol` y las pruebas unitarias iniciales están incorporados. La conexión de SeasonToken notifica cambios de saldo elegible; los saldos recibidos por transferencias ordinarias no elevan puntuación. La finalización extrae hasta 20 wallets del heap sin recorrer el universo completo.

Quedan pendientes: aprobar el desempate, confirmar el número final de puestos, probar con 18.000 wallets simuladas, medir gas, y conectar el ranking con PrizeVault. No está desplegado ni auditado.

La pausa de emergencia está centralizada en SeasonManager mediante `gameTimestamp()`. Los contratos de producción, fuerza, avatares, combate, escudos, potenciadores, objetivos, NFT, ranking y venta consultan ese reloj virtual. Las transferencias de token de temporada se bloquean mientras está pausado. PrizeVault conserva `block.timestamp` únicamente para el plazo real de 30 días de reclamo y barrido de premios.
