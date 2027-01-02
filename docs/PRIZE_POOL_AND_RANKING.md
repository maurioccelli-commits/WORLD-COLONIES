# Pozo de premios, elegibilidad y ranking — WORLD COLONIES

**Estado:** reglas económicas actualizadas para 100 posiciones, ranking con cuatro variables de desempate y premios proporcionales entre posiciones ocupadas. La rama sigue siendo candidata; no está fusionada ni desplegada.

## 1. Financiación del pozo

Todos los ingresos de la DApp en WLD —parcelas, avatares, escudos, potenciadores y cualquier otra venta— se distribuyen siempre con la misma regla:

- 72,5% al pozo de premios de la temporada.
- 12,5% a desarrollo y operación, incluido el gas necesario para operar la DApp.
- 10% al creador.
- 5% a la tesorería de liquidez.

El pozo de premios en WLD es el incentivo económico central del juego. El pool de liquidez del token de temporada es secundario y no existe obligación de sostener su precio ni de recomprar token de temporada al terminar la temporada.

## 2. Distribución de premios: hasta 100 posiciones

La distribución publicada en las reglas de World App es:

| Puesto | Premio |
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
| 11.º–30.º | 1% por puesto |
| 31.º–50.º | 0,5% por puesto |
| 51.º–100.º | 0,33% por puesto |
| **Total** | **100%** |

Los pesos equivalen a 10.000 BPS: 5.350 BPS para los diez primeros, 2.000 BPS para los puestos 11–30, 1.000 BPS para los puestos 31–50 y 1.650 BPS para los puestos 51–100.

### Menos de 100 ganadores

Si hay menos de 100 ganadores, los pesos de las posiciones ocupadas se normalizan proporcionalmente para distribuir el pozo completo. No se dejan premios sin distribuir.

Para cada ganador:

`premio_i = pozo × peso_i / suma_de_pesos_ocupados`

Los importes se calculan con aritmética entera en la unidad mínima de WLD. Los residuos indivisibles se asignan determinísticamente a los puestos superiores, empezando por el primero, hasta distribuir el pozo completo.

## 3. Puntuación y desempate

La puntuación principal se genera exclusivamente mediante:

- Producción efectivamente cobrada.
- Producción obtenida mediante robos válidos y no nulos.

token de temporada conserva sus 18 decimales. Para comparar la puntuación principal del ranking se utiliza una precisión separada de 6 decimales (conversión de unidades token de temporada de 18 a 6 decimales). Los saldos ERC-20 no se redondean ni modifican.

Cuando varios participantes terminan con la misma puntuación principal a seis decimales, se comparan estas cuatro variables:

| Variable | Criterio ganador |
|---|---|
| A | Mayor puntuación procedente de producción efectivamente cobrada. |
| B | Mayor puntuación procedente de robos válidos. |
| C | Mayor cantidad de robos válidos no nulos. |
| D | Menor timestamp: quién alcanzó primero la puntuación total con la que terminó la temporada. |

Cada variable otorga un punto a quien obtiene el mejor resultado. Si varios jugadores comparten el mejor resultado de una variable, todos reciben ese punto. Gana quien acumula más puntos.

Si varios jugadores empatan también en puntos de desempate, el indexador compara los valores de A, B, C y D en ese orden para establecer un orden determinista. La dirección de wallet se utiliza únicamente como último recurso técnico si todos los valores anteriores coinciden exactamente.

El ganador del desempate ocupa la posición superior y los demás ocupan las posiciones siguientes. Cada uno cobra el premio de su posición definitiva: no se suman ni comparten premios cuando las variables resuelven el orden.

## 4. Elegibilidad

La puntuación se genera independientemente del saldo token de temporada que conserve el jugador. Para figurar en el ranking, la wallet debe haber comprado al menos una parcela de esa temporada y tener puntuación positiva.

**Generan puntuación**
- Producción efectivamente reclamada y acreditada.
- Robos válidos con importe efectivamente sustraído y acreditado.

**No generan puntuación**
- token de temporada comprado en un DEX.
- token de temporada recibido mediante una transferencia ERC-20 ordinaria.
- Intentos de ataque con botín cero.

Comprar, vender, transferir o gastar token de temporada no modifica la puntuación histórica. No existe un saldo token de temporada elegible ni token de temporada bloqueado para combate: la puntuación permanece registrada aunque el jugador transfiera o gaste sus tokens. Sin embargo, el saldo actual de la wallet determina la fuerza de los ataques futuros, dividida entre todos sus avatares; vender o transferir token de temporada reduce esa fuerza desde el siguiente ataque. La titularidad de al menos una parcela de la temporada es una condición independiente para integrar el ranking.

## 5. Ranking final mediante indexador y Merkle

El indexador reconstruye el ranking final desde eventos y consultas de solo lectura al contrato. El contrato conserva la fuente de verdad de las cantidades y métricas.

La hoja Merkle liga `seasonId`, `snapshotBlock`, `account`, puntuación principal exacta, posición e importe del premio. La puntuación exacta en la hoja permite verificar el registro on-chain aunque el orden competitivo compare a seis decimales.

La raíz se publica en `MerklePrizeVault`. No existe una espera de 24 horas ni un período de revisión obligatorio; la administración realiza las tres verificaciones independientes desde la pestaña administrativa y activa manualmente los claims cuando las tres están aprobadas.

## 6. Cobro del premio

Para cobrar:

1. La prueba Merkle debe corresponder a la temporada, bloque, wallet, puntuación, puesto e importe.
2. El contrato verifica que la puntuación registrada coincide con la hoja y que la wallet conserva al menos una parcela de esa temporada.
3. El ganador debe disponer de token de temporada suficiente para quemar exactamente una cantidad igual a su puntuación final (misma unidad de 18 decimales).
4. En la misma transacción, el contrato quema esos token de temporada y transfiere el premio WLD una sola vez.

La quema no genera ni reduce puntos y no altera el ranking. No se exige un saldo elegible, bloqueo ni depósito separado: se comprueba el balance ERC-20 real de la wallet y se quema saldo ordinario de la moneda de la temporada. No hay reservas de token de temporada para ataque o defensa. Si la quema o el pago WLD falla, toda la transacción se revierte.

El plazo para reclamar es de 30 días desde la activación manual de los claims por la administración. Después, el saldo no reclamado puede asignarse a administración conforme a las reglas del vault.

## 7. Producción continua y ataques

La producción se acumula continuamente por tiempo transcurrido. El mapa presenta una estimación; no reserva ni congela el saldo.

Al ejecutar un ataque, el contrato actualiza la producción pendiente hasta el timestamp efectivo de ejecución y aplica la fórmula de robo aprobada sobre ese saldo. Si el defensor cobra primero, ese saldo deja de estar pendiente. Como la producción continúa, el ataque posterior solo puede robar lo nuevo acumulado después del cobro; si no se acumuló nada, el botín y la puntuación por robo son cero. Nunca se roba producción futura ni ya reclamada.

## 8. Pendiente antes de producción

- Ejecutar CI completa para esta actualización de contratos, indexador y pruebas.
- Completar integración end-to-end real de World App/MiniKit.
- Alojar y monitorear el indexador y configurar `rankingApiUrl`.
- Completar revisión interna de seguridad y simulaciones. No se contratará auditoría externa paga.
- No fusionar ni desplegar sin autorización expresa.

## 7. Fuente oficial de clasificación y premios

La clasificación que determina los puestos y los importes de premios es exclusivamente la generada por el indexador externo, a partir de un snapshot on-chain verificable y publicada mediante una raíz Merkle en `MerklePrizeVault`. El indexador aplica los desempates A–D definidos en la sección 3 y limita la asignación a las primeras 100 posiciones.

`RankingEngine.sol` es un componente auxiliar heredado y no participa en el cierre oficial ni determina premios. La única fuente oficial del ranking final es la reconstrucción externa reproducible y verificable, publicada mediante Merkle. El cierre de producción y la publicación de la raíz no deben depender de que RankingEngine complete un segundo ranking on-chain; sus datos pueden conservarse como diagnóstico, nunca como gate de cierre. Si el indexador externo o la reconstrucción independiente no están disponibles o discrepan, la raíz no se publica o las verificaciones administrativas no se aprueban, y los claims permanecen bloqueados.
