# Diseño del juego — WORLD COLONIES

## Visión

WORLD COLONIES es un juego Web3 competitivo de temporadas sobre World Chain, con un mundo limitado a 18.000 parcelas. Los jugadores compran parcelas con WLD real; cada parcela produce el token de la temporada. Los jugadores pueden atacar parcelas rivales para robar producción acumulada y compiten por un pozo de premios al cierre.

Cada temporada tiene un token propio, negociable contra WLD en un pool de Uniswap. Comprar tokens no concede ventajas competitivas ni puntos para el ranking: la competición reconoce únicamente tokens obtenidos jugando y conservados en la wallet al instante de cierre.

## Ciclo principal

1. Conectar una wallet compatible con World Chain.
2. Comprar una o más parcelas pagando WLD real.
3. Acumular producción del token vigente en las parcelas.
4. Retirar la producción acumulada, con disponibilidad por intervalos horarios.
5. Atacar parcelas rivales para intentar robar parte de su producción acumulada.
6. Administrar el holding elegible, que afecta automáticamente la fuerza ofensiva y la defensa distribuida entre las parcelas.
7. Competir por el ranking de temporada.
8. Al segundo exacto de finalización, tomar una instantánea on-chain del saldo elegible conservado en cada wallet y distribuir el pozo según las posiciones.

## Reglas centrales acordadas

- Duración inicial de temporada: 15 días exactos (360 horas), con inicio y cierre fijados on-chain e inmutables una vez creada.
- Mundo de máximo 18.000 parcelas, no transferibles ni vendibles entre jugadores.
- Compra de parcelas con WLD real; las parcelas son NFT soulbound permanentemente vinculados a la wallet compradora.
- Un token ERC-20 distinto por temporada.
- Producción fija por parcela, con tasa por definir.
- Retiro de producción por acumulación horaria.
- Ataques con fuerza calculada automáticamente a partir del holding elegible del atacante.
- Defensa calculada automáticamente a partir del holding elegible del defensor y distribuida equitativamente entre todas sus parcelas.
- Cinco ataques por jugador cada seis horas. Los ataques fallidos consumen intento; no se acumulan intentos no utilizados.
- Los ataques exitosos transfieren al atacante tanto el token robado como su atribución competitiva; el defensor pierde esa misma cantidad elegible.
- El ranking usa una instantánea en el segundo exacto del cierre.
- Solo cuentan tokens obtenidos por producción o robos válidos que continúen en la wallet en el instante de la instantánea.
- Los tokens comprados en Uniswap no cuentan. Vender tokens ganados reduce la cantidad elegible que permanece en la wallet.
- El token de cada temporada tendrá un pool contra WLD en Uniswap.
- Cada venta de parcela en WLD se distribuye en tres destinos separados: 70% al pozo de premios, 20% a desarrollo y operación y 10% a la participación del creador.
- Propuesta inicial de ranking: premiar a los 20 primeros, con porcentajes por posición documentados en docs/PRIZE_POOL_AND_RANKING.md.
- Los fondos del pozo de premios, desarrollo y posiciones de liquidez son circuitos separados.

## Documentos de referencia

- docs/SEASONAL_GAMEPLAY_SPEC.md: reglas funcionales completas.
- docs/PRIZE_POOL_AND_RANKING.md: división de ingresos de parcelas, tabla de premios, ranking y contabilidad transparente.
- docs/TECHNICAL_ARCHITECTURE.md: arquitectura técnica general.
- docs/ONCHAIN_CONTRACT_DESIGN.md: diseño detallado de contratos y flujos on-chain.

La distribución económica 70/20/10 es el criterio vigente del diseño. La tabla top 20, empates y premios no reclamados siguen pendientes de aprobación final.

## Estado de implementación

Las reglas anteriores son el diseño funcional, no funcionalidades ya implementadas. El código recuperado inicialmente contenía una economía distinta basada en edificios, recursos y CLY común. Debe considerarse material técnico reutilizable, no una implementación de las temporadas, los ataques, la procedencia de tokens, el ranking ni los premios descritos aquí.

No iniciar un despliegue de mainnet ni aceptar WLD real hasta que la nueva economía esté especificada, implementada, probada y revisada en profundidad.
