# Ranking externo y cobro de premios Merkle — WORLD COLONIES

## Fuente de puntuación y snapshot

El contrato SeasonToken conserva la fuente de verdad de la puntuación. El indexador reconstruye los candidatos a partir de eventos `ScoreAccrued` emitidos por el token y consulta los valores contractuales en un único `snapshotBlock`; no acepta puntuaciones ni saldos declarados por jugadores.

La puntuación principal se genera únicamente cuando:
- Se acredita producción efectivamente cobrada.
- Se acredita un robo válido con botín mayor que cero.

Comprar token de temporada, recibir transferencias o realizar ataques con botín cero no genera puntuación. El saldo ERC-20 disponible no determina la posición.

El token de temporada conserva sus 18 decimales. La comparación de la puntuación principal y de las métricas A y B usa seis decimales mediante división entera por `10^12`; el snapshot conserva la puntuación exacta de 18 decimales para verificar el claim.

Después de que `ProductionEngine.productionFinalized()` y `SeasonToken.productionFinalized()` sean verdaderos en el bloque solicitado, el indexador consulta:
- `SeasonToken.rankingScoreOf(wallet)`.
- `SeasonToken.productionScoreOf(wallet)`.
- `SeasonToken.theftScoreOf(wallet)`.
- `SeasonToken.validTheftCountOf(wallet)`.
- `SeasonToken.lastScoreAccruedAt(wallet)`.
- `SeasonalLandNFT.purchasedLandCountOf(wallet)`.

Solo entran al ranking final las wallets con puntuación positiva a seis decimales y al menos una parcela comprada de esa temporada. El indexador limita el resultado final a las primeras 100 posiciones.

## Desempate

Cuando varios participantes tienen la misma puntuación principal a seis decimales, se comparan cuatro variables:

A. Mayor puntuación por producción efectivamente cobrada.
B. Mayor puntuación obtenida por robos válidos.
C. Mayor cantidad de robos válidos no nulos.
D. Menor timestamp: quién alcanzó primero la puntuación total con la que terminó la temporada. Las liquidaciones automáticas de producción pendientes se fechan al `endTime` de la temporada, no al bloque posterior en que el finalizador procesa el lote.

Cada variable otorga un punto a quien obtiene el mejor resultado. Si varios participantes comparten el mejor valor de una variable, todos reciben ese punto. Se ordena por puntos de desempate descendentes. Si persiste igualdad de puntos, se comparan los valores A, B, C y D en ese orden. La dirección de wallet es únicamente el último recurso técnico si los cuatro valores coinciden exactamente.

El desempate asigna posiciones consecutivas. Cada jugador recibe el premio de su posición definitiva; no se suman ni comparten premios por empate.

## Distribución de premios: hasta 100 posiciones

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

La tabla base suma 100%. Si hay menos de 100 ganadores, los pesos de las posiciones ocupadas se normalizan proporcionalmente para distribuir el pozo completo. La división se realiza en unidades mínimas de WLD y el residuo indivisible se asigna, de una unidad por vez, a los puestos superiores. Si no hay ganadores elegibles o el pozo contiene cero WLD, el snapshot Merkle no crea asignaciones reclamables.

## Formato y API Merkle

Cada hoja Merkle liga `seasonId`, `snapshotBlock`, `account`, puntuación principal exacta, `rank` e importe del premio. La raíz compromete las asignaciones. El archivo de snapshot también expone las métricas A–D, puntos de desempate, cadena, contratos, bloque, importe del pozo y pruebas individuales.

Endpoints:
- `GET /health`
- `GET /api/seasons/:seasonId/ranking`
- `GET /api/seasons/:seasonId/proof/:wallet`

El ranking en vivo y el definitivo admiten hasta 100 posiciones. Después de publicar la raíz, el endpoint de ranking sirve las asignaciones comprometidas. El endpoint de prueba solo entrega una prueba cuando la temporada está finalizada. El servicio respeta SeasonManager módulo 5; el vault controla de forma independiente el módulo 7 para los claims.

## Ciclo on-chain

1. Las ventas de parcelas, avatares y consumibles depositan en WLD el porcentaje correspondiente al pozo de premios en `MerklePrizeVault`.
2. El finalizador liquida la producción restante en lotes acotados. Deben quedar finalizados tanto ProductionEngine como SeasonToken.
3. El indexador escanea los eventos `ScoreAccrued` desde el bloque de despliegue hasta el bloque snapshot y consulta las métricas y la elegibilidad de cada candidato en ese mismo bloque.
4. El administrador o un finalizador autorizado para esa temporada publica raíz, bloque snapshot, cantidad de ganadores y total asignado. El vault rechaza más de 100 ganadores y, si hay al menos uno, exige que la asignación declarada sea exactamente igual al pozo completo.
5. Tras publicar la raíz, la administración ejecuta las tres comprobaciones internas: ranking, billeteras/eligibilidad y cálculos. No existe espera obligatoria.
6. Cuando las tres comprobaciones están registradas como OK, únicamente la administración puede ejecutar manualmente `finalizeSeason` para habilitar los claims. La función no es pública y el workflow automatizado nunca la ejecuta.
7. Cada ganador reclama una sola vez con su prueba Merkle. El plazo de claim es de 30 días desde la activación manual de los claims por la administración.

El contrato comprueba que el bloque snapshot no sea anterior al bloque en que se finalizó la producción. Esto evita publicar una fotografía previa a la liquidación final.

## Condición de cobro

`claimPrize` verifica la prueba Merkle, la puntuación contractual exacta, la posición e importe comprometidos, y que el ganador conserve al menos una parcela comprada de esa temporada.

Para cobrar, el ganador debe disponer de token de temporada suficiente para quemar exactamente una cantidad igual a su puntuación final, en unidades de 18 decimales. El vault invoca `SeasonToken.burnForPrize`, que solo acepta llamadas del vault registrado para esa temporada. La quema y la transferencia WLD ocurren en la misma transacción: si cualquiera falla, todo se revierte. La quema no cambia la puntuación ni el puesto; no existe saldo elegible, bloqueo ni depósito separado. Transferir o gastar token de temporada no elimina los puntos, pero el jugador deberá volver a adquirir la cantidad necesaria si ya no la tiene.

Después de 30 días desde la activación manual de los claims, cualquier cuenta puede ejecutar el barrido del saldo no reclamado; el destino contractual es el administrador de SeasonManager.

## Límites y controles de verificación

La prueba Merkle garantiza que wallet, snapshot, puntuación, puesto e importe pertenecen a la raíz publicada. **El contrato no recalcula el ranking completo ni demuestra que el indexador haya incluido a todos los candidatos.** Tampoco existe un challenge on-chain que permita disputar automáticamente una raíz incorrecta. La revisión es operativa y exclusivamente interna; no tiene plazo mínimo ni espera obligatoria.

Antes de dejar que la raíz se finalice, un operador independiente debe reconstruir el snapshot desde la misma red, SeasonManager, bloque de despliegue y bloque snapshot, y comparar como mínimo:
- chainId y direcciones de SeasonManager, SeasonToken, LandNFT y MerklePrizeVault;
- bloque snapshot y estado de finalización de producción;
- lista completa de wallets candidatas derivadas de `ScoreAccrued`;
- elegibilidad por parcela y puntuación positiva;
- puntuaciones exactas, métricas A–D, desempates y orden;
- cantidad de ganadores (máximo 100), importes individuales y suma exacta igual al pozo;
- raíz Merkle y pruebas de una muestra de ganadores, además de los extremos del ranking.

La publicación por un finalizador autorizado no sustituye esta revisión independiente. Si se detecta un error antes de finalizar, el administrador debe cancelar la raíz y publicar una corregida. No se debe automatizar la habilitación de claims: la publicación puede automatizarse, pero el cierre final exige las tres comprobaciones internas y la acción manual del administrador.

## Ejecución del indexador y finalizador

Configurar `RPC_URL`, `SEASON_MANAGER_ADDRESS`, `DATABASE_URL` y `DEPLOYMENT_BLOCK`. Para varias temporadas, usar `DEPLOYMENT_BLOCK_<seasonId>`. PostgreSQL conserva candidatos y cursor; la blockchain sigue siendo fuente de verdad y el snapshot final debe reconstruirse desde eventos y lecturas on-chain.

`finalize-merkle-season.js` obtiene ProductionEngine y MerklePrizeVault desde SeasonManager. La wallet finalizadora requiere autorización por temporada mediante `setAuthorizedFinalizer(seasonId, wallet, true)`; ese permiso solo permite publicar la raíz y puede revocarse. El workflow de GitHub Actions está desactivado por defecto: solo se ejecuta en `main` cuando `ENABLE_MERKLE_FINALIZER=YES` y sus secretos/variables están configurados. Cuando se habilita, revisa temporadas cada cinco minutos, liquida producción y publica raíces; no ejecuta `finalizeSeason` ni habilita claims. Esa acción queda reservada al administrador tras la triple comprobación.

El snapshot local generado por el finalizador debe conservarse y estar disponible para revisión; la raíz publicada por sí sola no permite reconstruir la lista completa de participantes.
