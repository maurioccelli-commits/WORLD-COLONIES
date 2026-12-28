# Ranking externo y cobro de premios Merkle — WORLD COLONIES

## Fuente de puntuación y snapshot

El contrato SeasonToken conserva la fuente de verdad de la puntuación. El indexador no acepta saldos declarados por jugadores ni depende del balance ERC-20 que el jugador conserve.

La puntuación principal se genera únicamente cuando:
- Se acredita producción efectivamente cobrada.
- Se acredita un robo válido con botín mayor que cero.

Comprar CLY, recibir transferencias o realizar ataques con botín cero no genera puntuación.

CLY conserva sus 18 decimales. La comparación de la puntuación principal y de las dos variables de puntuación usa seis decimales, convirtiendo unidades de 18 a 6 decimales sin modificar ni redondear los saldos ERC-20. El snapshot conserva la puntuación exacta para verificar el claim.

Después de `ProductionEngine.productionFinalized()` y `SeasonToken.productionFinalized()`, el indexador fija un bloque y consulta:
- `SeasonToken.rankingScoreOf(wallet)`.
- `SeasonToken.productionScoreOf(wallet)`.
- `SeasonToken.theftScoreOf(wallet)`.
- `SeasonToken.validTheftCountOf(wallet)`.
- `SeasonToken.lastScoreAccruedAt(wallet)`.
- `SeasonalLandNFT.purchasedLandCountOf(wallet)`.

El ranking se ordena por puntos positivos obtenidos mediante producción efectivamente cobrada y robos válidos no nulos. Para integrar el ranking, la wallet debe tener al menos una parcela comprada de esa temporada. El saldo CLY no modifica la puntuación.

## Desempate

Cuando varios participantes tienen la misma puntuación principal a seis decimales, se comparan cuatro variables:

A. Mayor puntuación por producción efectivamente cobrada.
B. Mayor puntuación obtenida por robos válidos.
C. Mayor cantidad de robos válidos no nulos.
D. Menor timestamp: quién alcanzó primero la puntuación total con la que terminó la temporada. Las liquidaciones automáticas de producción pendientes se fechan al endTime de la temporada, no al bloque posterior en que el finalizador procesa el lote.

Cada variable otorga un punto a quien obtiene el mejor resultado. Si varios participantes comparten el mejor valor de una variable, todos reciben ese punto. Se ordena por puntos de desempate descendentes. Si persiste igualdad de puntos, se comparan los valores A, B, C y D en ese orden. La dirección de wallet es únicamente el último recurso técnico si los cuatro valores coinciden exactamente.

El desempate asigna posiciones consecutivas. Cuando el orden queda resuelto, cada jugador cobra el porcentaje de su posición: no se suman ni comparten premios.

## Distribución de premios: 100 posiciones

| Puesto | Porcentaje base |
|---|---:|
| 1.º | 15% |
| 2.º | 10% |
| 3.º | 7% |
| 4.º | 5% |
| 5.º | 4% |
| 6.º | 3,5% |
| 7.º | 3% |
| 8.º | 2,5% |
| 9.º | 2% |
| 10.º | 1,5% |
| 11.º–30.º | 1% cada uno |
| 31.º–50.º | 0,5% cada uno |
| 51.º–100.º | 0,33% cada uno |

Los pesos de las posiciones ocupadas se normalizan para distribuir el pozo completo cuando hay menos de 100 ganadores. Los residuos indivisibles de la unidad mínima de WLD se asignan de forma determinista a los puestos superiores. El indexador limita el ranking a las primeras 100 posiciones después de resolver los desempates. Si el pozo contiene cero WLD, el snapshot Merkle no crea ganadores ni asignaciones reclamables; el ranking en vivo sigue disponible para consulta.

## Formato y API Merkle

La hoja Merkle liga `seasonId`, `snapshotBlock`, `account`, puntuación principal exacta, `rank` e importe del premio. La raíz compromete el orden y las asignaciones; el archivo de snapshot expone también las cuatro métricas y los puntos de desempate para revisión independiente.

Endpoints:
- `GET /health`
- `GET /api/seasons/:seasonId/ranking`
- `GET /api/seasons/:seasonId/proof/:wallet`

El endpoint de ranking sirve hasta 100 participantes en vivo antes de publicar la raíz y las asignaciones Merkle finales después de la publicación. Respeta SeasonManager módulo 5. El endpoint de prueba permanece disponible para una raíz finalizada; el vault controla de forma independiente el módulo 7 para claims.

## Ciclo on-chain

1. Las ventas de parcelas, avatares y consumibles depositan en WLD el porcentaje del pozo en `MerklePrizeVault`.
2. El finalizador liquida la producción restante en lotes acotados.
3. El indexador construye el snapshot final y el árbol Merkle.
4. El administrador o un finalizador autorizado por temporada publica raíz, bloque, cantidad de ganadores y total asignado. Si hay ganadores, `MerklePrizeVault` rechaza la publicación salvo que el total asignado sea exactamente igual al pozo completo de esa temporada; el indexador normaliza los pesos ocupados y distribuye también el residuo de redondeo. Además, `SeasonToken` registra `productionFinalizedBlock` al cerrar la producción y el vault rechaza cualquier `snapshotBlock` anterior a ese bloque, incluso si la producción ya aparece finalizada al momento de publicar.
5. Se abre un período público de revisión de 24 horas. El administrador puede cancelar una raíz no finalizada y publicar una corregida.
6. Al finalizar la revisión, `finalizeSeason` habilita los claims.
7. Cada ganador reclama una sola vez con su prueba Merkle.

## Condición de cobro

El premio se determina por la puntuación y la posición del snapshot. `claimPrize` verifica la prueba Merkle, comprueba que la puntuación registrada coincide con la hoja y que el ganador conserva al menos una parcela de esa temporada.

Para cobrar, el ganador debe disponer de CLY suficiente para quemar exactamente una cantidad igual a su puntuación final (unidades de 18 decimales). El vault invoca `SeasonToken.burnForPrize`, que solo acepta llamadas del vault registrado para esa temporada. La quema y la transferencia WLD ocurren en la misma transacción: si cualquiera falla, todo se revierte. La quema no cambia la puntuación ni el puesto; no existe saldo elegible, bloqueo ni depósito separado. Transferir o gastar CLY no elimina los puntos, pero el jugador deberá volver a adquirir la cantidad necesaria si ya no la tiene.

El plazo de cobro es de 30 días desde el cierre de la temporada; después, el vault puede asignar a administración el saldo no reclamado.

## Límites de verificación

La prueba Merkle garantiza que wallet, snapshot, puntuación, puesto e importe pertenecen a la raíz publicada. El contrato no recalcula el ranking completo ni demuestra que el indexador incluyó a todos los participantes. Antes de finalizar, el operador debe reconstruir independientemente el snapshot usando la misma chain, bloque de despliegue y bloque snapshot. El período de 24 horas es una ventana de revisión operativa, no un challenge on-chain.

## Ejecución del indexador y finalizador

Configurar `RPC_URL`, `SEASON_MANAGER_ADDRESS`, `DATABASE_URL` y `DEPLOYMENT_BLOCK`. Para varias temporadas, usar `DEPLOYMENT_BLOCK_<seasonId>`. La base PostgreSQL guarda candidatos y cursor; la blockchain sigue siendo fuente de verdad.

`finalize-merkle-season.js` obtiene ProductionEngine y MerklePrizeVault desde SeasonManager. La wallet finalizadora requiere autorización por temporada con `setAuthorizedFinalizer(seasonId, wallet, true)`; ese permiso solo permite publicar la raíz y puede revocarse. El workflow de GitHub Actions permanece desactivado por defecto.
