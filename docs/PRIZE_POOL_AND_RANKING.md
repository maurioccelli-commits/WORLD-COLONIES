# Pozo de premios, elegibilidad y ranking — WORLD COLONIES

**Estado:** reglas económicas actualizadas para 100 posiciones, ranking con cuatro variables de desempate y premios proporcionales entre posiciones ocupadas. La rama sigue siendo candidata; no está fusionada ni desplegada.

## 1. Financiación del pozo

Las ventas de parcelas, avatares, escudos y potenciadores en WLD distribuyen cada ingreso de esta forma:

- 75% al pozo de premios de la temporada.
- 10% a desarrollo directo.
- 10% al creador.
- 5% a la tesorería de liquidez, incluido dentro del 15% total de desarrollo y operación.

El reparto interno de las ventas es 75% al pozo de premios, 10% a desarrollo directo, 5% a la tesorería de liquidez (dentro del 15% de desarrollo y operación) y 10% al creador. La presentación pública muestra 75% al pozo y 25% a desarrollo y operación, sin desglosar el creador. El pozo de premios en WLD es el incentivo económico central del juego. El pool de liquidez del token de temporada es secundario y no existe obligación de sostener su precio ni de recomprar CLY al terminar la temporada.

## 2. Distribución de premios: 100 posiciones

La distribución base sobre 10.000 BPS es:

| Puesto | Premio base |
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
| **Total** | **100%** |

### Menos de 100 ganadores

Los porcentajes de las posiciones ocupadas se normalizan para repartir el pozo completo. No se dejan premios vacantes sin distribuir.

Para cada posición ocupada:

`premio_i = pozo × peso_i / suma_de_pesos_de_posiciones_ocupadas`

Ejemplo: con 50 ganadores, la suma de los pesos de las primeras 50 posiciones es 8.350 BPS. Cada premio se calcula respecto de esos 8.350 BPS, no respecto de 10.000. Así, el 100% del pozo se distribuye entre los 50 participantes.

Los residuos indivisibles en la unidad mínima de WLD se asignan determinísticamente a los puestos superiores, empezando por el primero, hasta distribuir el pozo completo.

## 3. Puntuación y desempate

La puntuación principal se genera exclusivamente mediante:

- Producción efectivamente cobrada.
- Producción obtenida mediante robos válidos y no nulos.

CLY conserva sus 18 decimales. Para comparar la puntuación principal del ranking se utiliza una precisión separada de 6 decimales (conversión de unidades CLY de 18 a 6 decimales). Los saldos ERC-20 no se redondean ni modifican.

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

La puntuación se genera independientemente del saldo CLY que conserve el jugador. Para figurar en el ranking, la wallet debe haber comprado al menos una parcela de esa temporada y tener puntuación positiva.

**Generan puntuación**
- Producción efectivamente reclamada y acreditada.
- Robos válidos con importe efectivamente sustraído y acreditado.

**No generan puntuación**
- CLY comprado en un DEX.
- CLY recibido mediante una transferencia ERC-20 ordinaria.
- Intentos de ataque con botín cero.

Comprar, vender, transferir o gastar CLY no modifica la puntuación histórica. No existe un saldo CLY elegible ni CLY bloqueado para combate: la puntuación permanece registrada aunque el jugador transfiera o gaste sus tokens. Sin embargo, el saldo actual de la wallet determina la fuerza de los ataques futuros, dividida entre todos sus avatares; vender o transferir CLY reduce esa fuerza desde el siguiente ataque. La titularidad de al menos una parcela de la temporada es una condición independiente para integrar el ranking.

## 5. Ranking final mediante indexador y Merkle

El indexador reconstruye el ranking final desde eventos y consultas de solo lectura al contrato. El contrato conserva la fuente de verdad de las cantidades y métricas.

La hoja Merkle liga `seasonId`, `snapshotBlock`, `account`, puntuación principal exacta, posición e importe del premio. La puntuación exacta en la hoja permite verificar el registro on-chain aunque el orden competitivo compare a seis decimales.

La raíz se publica en `MerklePrizeVault` y queda disponible durante 24 horas para revisión. El período de revisión es operativo; no constituye un sistema on-chain de challenge.

## 6. Cobro del premio

Para cobrar:

1. La prueba Merkle debe corresponder a la temporada, bloque, wallet, puntuación, puesto e importe.
2. El contrato verifica que la puntuación registrada coincide con la hoja y que la wallet conserva al menos una parcela de esa temporada.
3. El ganador debe disponer de CLY suficiente para quemar exactamente una cantidad igual a su puntuación final (misma unidad de 18 decimales).
4. En la misma transacción, el contrato quema esos CLY y transfiere el premio WLD una sola vez.

La quema no genera ni reduce puntos y no altera el ranking. No se exige un saldo elegible, bloqueo ni depósito separado: se comprueba el balance ERC-20 real de la wallet y se quema saldo ordinario de la moneda de la temporada. No hay reservas de CLY para ataque o defensa. Si la quema o el pago WLD falla, toda la transacción se revierte.

El plazo para reclamar es de 30 días desde el cierre de la temporada. Después, el saldo no reclamado puede asignarse a administración conforme a las reglas del vault.

## 7. Producción continua y ataques

La producción se acumula continuamente por tiempo transcurrido. El mapa presenta una estimación; no reserva ni congela el saldo.

Al ejecutar un ataque, el contrato actualiza la producción pendiente hasta el timestamp efectivo de ejecución y aplica la fórmula de robo aprobada sobre ese saldo. Si el defensor cobra primero, ese saldo deja de estar pendiente. Como la producción continúa, el ataque posterior solo puede robar lo nuevo acumulado después del cobro; si no se acumuló nada, el botín y la puntuación por robo son cero. Nunca se roba producción futura ni ya reclamada.

## 8. Pendiente antes de producción

- Ejecutar CI completa para esta actualización de contratos, indexador y pruebas.
- Completar integración end-to-end real de World App/MiniKit.
- Alojar y monitorear el indexador y configurar `rankingApiUrl`.
- Completar revisión interna de seguridad y simulaciones. No se contratará auditoría externa paga.
- No fusionar ni desplegar sin autorización expresa.
